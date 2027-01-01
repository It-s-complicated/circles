import 'server-only'

import { setTimeout } from 'node:timers/promises'
import { IdResolver } from '@atproto/identity'
import type { AtUriString, DidString, LexMap } from '@atproto/lex'
import { Client } from '@atproto/lex'
import type { Event as RepoEvent } from '@atproto/sync'
import { Firehose } from '@atproto/sync'
import { eq } from 'drizzle-orm'
import { env } from 'virtual:solid-env/server'

import { db } from '../db/client.ts'
import { publicCursors, publicRepos } from '../db/schema.ts'
import { logFailure } from '../log.ts'
import type { Pds } from '../network.ts'
import { followedPdses, ownPds, pdsOf } from '../network.ts'
import { refreshPerson } from '../people.ts'
import { INDEXED_COLLECTIONS, indexRecord, removeAllUnder, removeRecord } from './records.ts'

/** Hosts replay a limited window of events (a day by default). Older positions start over. */
const MAX_CURSOR_AGE = 12 * 60 * 60 * 1000
const COMMIT_TIMEOUT = 3000
/** For one answer. A PDS that takes longer is treated like one that is off. */
const PDS_TIMEOUT = 10_000
const RETRY_DELAY = 1000
const MAX_RETRY_DELAY = 10_000

const stopping = new AbortController()
const followers = followedPdses.map(follow)

/**
 * Resolves once existing public records are indexed. New ones then follow live.
 * Waits for the app's own PDS. Another one may be off or slow, and joins when it can.
 */
export const publicIndexReady: Promise<unknown> = Promise.all(followers.map(({ ready }) => ready))

export async function stopPublicIndex(): Promise<void> {
  stopping.abort()
  await Promise.all(followers.map(({ firehose }) => firehose.destroy()))
}

import.meta.hot?.dispose(stopPublicIndex)

type FoundRecord = { uri: AtUriString; value: LexMap }

type Follower = {
  ready: Promise<void>
  firehose: Firehose
  /** Whether a commit from this PDS has been indexed. */
  isIndexed: (did: string, rev: string) => boolean
}

/** Keeps the index up to date with the public repos of the accounts on one PDS. */
function follow(pds: Pds): Follower {
  const host = new Client({ service: pds.internalUrl })
  /** Accounts whose repo has to be copied again, because reading it failed. */
  const missed = new Set<DidString>()
  /** One change at a time, so that an old copy of a repo can't replace what came after it. */
  let lastChange = Promise.resolve()
  /**
   * The last commit from here that was indexed for each account since the server started.
   * Everything before it is too. Each PDS counts for itself, as an account may have two for a while.
   */
  const indexedRevs = new Map<string, string>()
  const isIndexed = (did: string, rev: string) => (indexedRevs.get(did) ?? '') >= rev
  /** The commit that is being indexed. */
  let rev: string | undefined
  /** Home PDS answers for the commit currently being handled, cleared once it finishes. */
  let commitPds: Map<DidString, Pds | null> | undefined

  const firehose = new Firehose({
    service: pds.internalUrl.replace(/^http/, 'ws'),
    idResolver: new IdResolver({ plcUrl: env.PLC_URL }),
    // Everything comes from the PDS that holds the accounts, which `pdsOf` makes
    // sure of. It has their keys, so signatures would prove nothing more. Events
    // from a relay would need these checks.
    unauthenticatedCommits: true,
    unauthenticatedHandles: true,
    filterCollections: INDEXED_COLLECTIONS,
    maxReconnectSeconds: MAX_RETRY_DELAY / 1000,
    runner: {
      getCursor: () => savedPosition()?.cursor ?? 0,
      // One commit can hold several records, and `handle` goes through all of them.
      // It only counts after the last one, or a restart in between would skip the rest.
      trackEvent: (did: DidString, seq, handle) =>
        change(did, async () => {
          // It's still there after a restart, because the position isn't saved.
          if (stopping.signal.aborted) return
          rev = undefined
          commitPds = new Map()
          try {
            await handle()
          } finally {
            commitPds = undefined
          }
          savePosition(seq)
          if (rev) indexedRevs.set(did, rev)
        }),
    },
    handleEvent: async (event) => {
      if ('collection' in event && isIndexed(event.did, event.rev)) return
      // The firehose would only report an error, and go on.
      await applyEvent(event).catch((error: unknown) => failed(event.did, error))
    },
    onError: (error) => logFailure('The public records of a PDS could not be followed', error),
  })

  const ready = Promise.withResolvers<void>()
  if (pds !== ownPds) void setTimeout(PDS_TIMEOUT).then(ready.resolve)
  void start()
  return { ready: ready.promise, firehose, isIndexed }

  async function start(): Promise<void> {
    // The PDS may be starting or restarting. Without its records there is nothing to show.
    for (
      let delay = RETRY_DELAY;
      !stopping.signal.aborted;
      delay = Math.min(delay * 2, MAX_RETRY_DELAY)
    ) {
      try {
        await copyMissedChanges()
        break
      } catch (error) {
        logFailure('Public circles could not be read, trying again', error)
        if (pds !== ownPds) ready.resolve()
        await setTimeout(delay)
      }
    }
    ready.resolve()
    if (stopping.signal.aborted) return
    // It replays events that the copy above already covers. `isIndexed` skips those.
    void firehose.start()
    while (!stopping.signal.aborted) {
      await copyMissedRepos()
      await setTimeout(MAX_RETRY_DELAY)
    }
  }

  function savedPosition() {
    return db.select().from(publicCursors).where(eq(publicCursors.pds, pds.url)).get()
  }

  function savePosition(cursor: number): void {
    // Until then, a restart has to copy everything.
    if (missed.size > 0) return
    const position = { pds: pds.url, cursor, savedAt: Date.now() }
    db.insert(publicCursors)
      .values(position)
      .onConflictDoUpdate({ target: publicCursors.pds, set: position })
      .run()
  }

  async function copyMissedChanges(): Promise<void> {
    const position = savedPosition()
    if (position && position.savedAt > Date.now() - MAX_CURSOR_AGE) return
    db.delete(publicCursors).where(eq(publicCursors.pds, pds.url)).run()
    for (const did of await listRepos()) missed.add(did)
    // Accounts that went away in the meantime aren't listed any more.
    const indexed = db.select().from(publicRepos).where(eq(publicRepos.pds, pds.url)).all()
    for (const { did } of indexed) missed.add(did)
    await copyMissedRepos()
  }

  /** One account at a time, and one that can't be read doesn't hold up the others. */
  async function copyMissedRepos(): Promise<void> {
    for (const did of missed) {
      await change(did, async () => {
        await syncRepo(did)
        missed.delete(did)
      })
    }
  }

  function change(did: DidString, run: () => Promise<void>): Promise<void> {
    lastChange = lastChange.then(run).catch((error: unknown) => failed(did, error))
    return lastChange
  }

  function failed(did: DidString, error: unknown): void {
    logFailure('A public repo could not be read, trying again', error)
    missed.add(did)
  }

  async function listRepos(): Promise<DidString[]> {
    const dids: DidString[] = []
    let cursor = ''
    do {
      const response = await fetch(
        `${pds.internalUrl}/xrpc/com.atproto.sync.listRepos?limit=1000&cursor=${encodeURIComponent(cursor)}`,
        { signal: AbortSignal.timeout(PDS_TIMEOUT) },
      )
      if (!response.ok) throw new Error(`listRepos answered ${response.status}`)
      const page: { cursor?: string; repos: { did: DidString; active?: boolean }[] } =
        await response.json()
      dids.push(...page.repos.filter(({ active }) => active !== false).map(({ did }) => did))
      cursor = page.cursor ?? ''
    } while (cursor)
    return dids
  }

  /** Brings the index in line with what this PDS says about an account now. */
  async function syncRepo(did: DidString): Promise<void> {
    const home = await pdsOf(did)
    const current = home === pds ? await currentRev(did) : null
    const records = current ? await readRepo(did) : []
    // They may have moved while this PDS was answering. Then the new one has the last word.
    if (home === pds && (await pdsOf(did)) !== pds) {
      await syncRepo(did)
      return
    }
    if (current) {
      replaceRepo(did, records)
      indexedRevs.set(did, current)
    } else {
      indexedRevs.delete(did)
      // Whoever moved to another PDS is gone here, and not there. Its records stay.
      if (home === pds || home === null) forgetRepo(did)
    }
  }

  /** The last commit of an account, or null if it isn't active here. */
  async function currentRev(did: DidString): Promise<string | null> {
    const response = await fetch(
      `${pds.internalUrl}/xrpc/com.atproto.sync.getRepoStatus?did=${encodeURIComponent(did)}`,
      { signal: AbortSignal.timeout(PDS_TIMEOUT) },
    )
    const status: { active?: boolean; rev?: string; error?: string } = await response.json()
    if (status.error === 'RepoNotFound') return null
    if (!response.ok) throw new Error(`getRepoStatus answered ${response.status}`)
    return status.active && status.rev ? status.rev : null
  }

  async function readRepo(did: DidString): Promise<FoundRecord[]> {
    const records: FoundRecord[] = []
    for (const collection of INDEXED_COLLECTIONS) {
      let cursor: string | undefined
      do {
        const { body } = await host.listRecords(collection, {
          repo: did,
          limit: 100,
          cursor,
          signal: AbortSignal.timeout(PDS_TIMEOUT),
        })
        records.push(...body.records)
        cursor = body.cursor
      } while (cursor)
    }
    return records
  }

  function replaceRepo(did: DidString, records: FoundRecord[]): void {
    // In one step, so that no request sees the repo half replaced.
    db.transaction(() => {
      forgetRepo(did)
      for (const { uri, value } of records) indexRecord(uri, value, { replace: false })
      db.insert(publicRepos).values({ did, pds: pds.url }).run()
    })
  }

  async function commitHome(did: DidString): Promise<Pds | null> {
    if (commitPds?.has(did)) return commitPds.get(did)!
    const home = await pdsOf(did)
    commitPds?.set(did, home)
    return home
  }

  async function applyEvent(event: RepoEvent): Promise<void> {
    if (event.event === 'account' || event.event === 'sync') {
      // An account came here, came back or went away, or its history was replaced.
      await syncRepo(event.did)
      missed.delete(event.did)
      return
    }
    // Someone who moved away may still have an account here.
    if ((await commitHome(event.did)) !== pds) return
    if (event.event === 'identity') {
      await refreshPerson(event.did)
      return
    }
    if (event.event === 'delete') removeRecord(event.uri.toString())
    else indexRecord(event.uri.toString(), event.record)
    ;({ rev } = event)
  }
}

function forgetRepo(did: DidString): void {
  removeAllUnder(`at://${did}`)
  db.delete(publicRepos).where(eq(publicRepos.did, did)).run()
}

/** Waits until the index has caught up with a commit, so that people see what they just wrote. */
export async function commitIndexed(did: string, rev: string): Promise<void> {
  const deadline = Date.now() + COMMIT_TIMEOUT
  const isIndexed = () => followers.some((follower) => follower.isIndexed(did, rev))
  while (!isIndexed() && Date.now() < deadline) await setTimeout(20)
}
