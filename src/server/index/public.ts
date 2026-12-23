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
import { handles, publicCursor } from '../db/schema.ts'
import { logFailure } from '../log.ts'
import {
  INDEXED_COLLECTIONS,
  indexRecord,
  removeAllUnder,
  removePublicRecords,
  removeRecord,
} from './records.ts'

/** Hosts replay a limited window of events (a day by default). Older positions start over. */
const MAX_CURSOR_AGE = 12 * 60 * 60 * 1000
const COMMIT_TIMEOUT = 3000
const RETRY_DELAY = 1000

/** The last commit indexed for each account since the server started. */
const indexedRevs = new Map<string, string>()

const host = new Client({ service: env.PDS_URL })
const firehose = new Firehose({
  service: env.PDS_URL.replace(/^http/, 'ws'),
  idResolver: new IdResolver({ plcUrl: env.PLC_URL }),
  // Everything comes from the PDS that holds the accounts, like the copy that
  // `copyRepo` makes. Events from a relay would need these checks.
  unauthenticatedCommits: true,
  unauthenticatedHandles: true,
  filterCollections: INDEXED_COLLECTIONS,
  getCursor: () => db.select().from(publicCursor).get()?.cursor ?? 0,
  handleEvent,
  onError: (error) => logFailure('A public record could not be indexed', error),
})

const stopping = new AbortController()

/** Resolves once existing public records are indexed. New ones then follow live. */
export const publicIndexReady: Promise<void> = start()

export function stopPublicIndex(): Promise<void> {
  stopping.abort()
  return firehose.destroy()
}

import.meta.hot?.dispose(stopPublicIndex)

async function start(): Promise<void> {
  // The PDS may be starting or restarting. Without its records there is nothing to show.
  while (!stopping.signal.aborted) {
    try {
      await copyMissedChanges()
      break
    } catch (error) {
      logFailure('Public circles could not be read, trying again', error)
      await setTimeout(RETRY_DELAY)
    }
  }
  // Replaying events that the copy above already covers changes nothing.
  if (!stopping.signal.aborted) void firehose.start()
}

async function copyMissedChanges(): Promise<void> {
  const position = db.select().from(publicCursor).get()
  if (!position || position.savedAt < Date.now() - MAX_CURSOR_AGE) {
    db.delete(publicCursor).run()
    const repos = await listRepos()
    // Accounts that went away in the meantime aren't listed any more.
    removePublicRecords()
    for (const did of repos) await copyRepo(did)
  }
}

async function listRepos(): Promise<DidString[]> {
  const dids: DidString[] = []
  let cursor = ''
  do {
    const response = await fetch(
      `${env.PDS_URL}/xrpc/com.atproto.sync.listRepos?limit=1000&cursor=${encodeURIComponent(cursor)}`,
    )
    if (!response.ok) throw new Error(`listRepos answered ${response.status}`)
    const page: { cursor?: string; repos: { did: DidString; active?: boolean }[] } =
      await response.json()
    dids.push(...page.repos.filter(({ active }) => active !== false).map(({ did }) => did))
    cursor = page.cursor ?? ''
  } while (cursor)
  return dids
}

async function copyRepo(did: DidString): Promise<void> {
  const records: { uri: AtUriString; value: LexMap }[] = []
  for (const collection of INDEXED_COLLECTIONS) {
    let cursor: string | undefined
    do {
      const { body } = await host.listRecords(collection, { repo: did, limit: 100, cursor })
      records.push(...body.records)
      cursor = body.cursor
    } while (cursor)
  }
  // In one step, so that no request sees the repo half replaced.
  db.transaction(() => {
    removeAllUnder(`at://${did}`)
    for (const { uri, value } of records) indexRecord(uri, value)
  })
}

async function handleEvent(event: RepoEvent): Promise<void> {
  if (event.event === 'create' || event.event === 'update') {
    indexRecord(event.uri.toString(), event.record)
  } else if (event.event === 'delete') {
    removeRecord(event.uri.toString())
  } else if (event.event === 'identity') {
    db.delete(handles).where(eq(handles.did, event.did)).run()
  } else if (event.event === 'account' && !event.active) {
    removeAllUnder(`at://${event.did}`)
  } else {
    // An account came back, or its history was replaced.
    await copyRepo(event.did)
  }

  // One commit can hold several records, handled one after the other. Record
  // the position after the last one, or a restart in between would skip the rest.
  setImmediate(() => {
    const position = { id: 1, cursor: event.seq, savedAt: Date.now() }
    db.insert(publicCursor)
      .values(position)
      .onConflictDoUpdate({ target: publicCursor.id, set: position })
      .run()
    if ('rev' in event) indexedRevs.set(event.did, event.rev)
  })
}

/** Waits until the index has caught up with a commit, so that people see what they just wrote. */
export async function commitIndexed(did: string, rev: string): Promise<void> {
  const deadline = Date.now() + COMMIT_TIMEOUT
  while ((indexedRevs.get(did) ?? '') < rev && Date.now() < deadline) await setTimeout(20)
}
