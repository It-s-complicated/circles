import 'server-only'

import type { DidString } from '@atproto/lex'
import { XrpcResponseError } from '@atproto/lex'
import type { SpaceReader, SpaceRefString } from '@atproto/lex-space'
import { and, eq } from 'drizzle-orm'

import { db } from '../db/client.ts'
import { spaceHints, spaceRepos, spaces } from '../db/schema.ts'
import { logFailure } from '../log.ts'
import { indexRecord, removeAllUnder } from './records.ts'

/** What a PDS answers for a repo that is empty, or whose account is switched off. */
const NOTHING_TO_READ = new Set([
  'RepoNotFound',
  'RepoTakendown',
  'RepoSuspended',
  'RepoDeactivated',
])

/** For one person's records. One slow PDS shouldn't use up the time for everyone else's. */
const REPO_TIMEOUT = 2000

const running = new Map<string, Promise<void>>()

/** Counts the changes to each space in the index since the server started. */
const versions = new Map<string, number>()

export const indexVersion = (space: SpaceRefString): number => versions.get(space) ?? 0

function changed(space: SpaceRefString): void {
  versions.set(space, indexVersion(space) + 1)
}

export function isIndexed(space: SpaceRefString, revision: string): boolean {
  const row = db.select().from(spaces).where(eq(spaces.uri, space)).get()
  return row?.revision === revision
}

/**
 * Copies whatever changed in a space into the index, reading with a credential
 * that the viewer was just granted. One at a time per space. If someone's records
 * can't be fetched, the revision isn't noted, and the next visit tries again.
 */
export async function syncSpace(
  reader: SpaceReader,
  revision: string,
  signal: AbortSignal,
): Promise<void> {
  const previous = running.get(reader.uri)
  const current = (async () => {
    // Whoever started that one reports its failure.
    await previous?.catch(() => {})
    if (!isIndexed(reader.uri, revision)) await copyChanges(reader, revision, signal)
  })()
  running.set(reader.uri, current)
  try {
    await current
  } finally {
    if (running.get(reader.uri) === current) running.delete(reader.uri)
  }
}

/** Forgets a space entirely, once its owner deleted it. */
export function forgetSpace(uri: SpaceRefString): void {
  changed(uri)
  removeAllUnder(uri)
  db.delete(spaceRepos).where(eq(spaceRepos.space, uri)).run()
  db.delete(spaceHints).where(eq(spaceHints.space, uri)).run()
  db.delete(spaces).where(eq(spaces.uri, uri)).run()
}

async function copyChanges(
  reader: SpaceReader,
  revision: string,
  signal: AbortSignal,
): Promise<void> {
  const space = reader.uri
  const indexed = new Map(
    db
      .select()
      .from(spaceRepos)
      .where(eq(spaceRepos.space, space))
      .all()
      .map(({ did, rev }) => [did, rev]),
  )

  // A repo can be listed again when it changes, or its writer is removed,
  // while the pages are read. The last entry is the current one.
  const revs = new Map<DidString, string>()
  for await (const writer of reader.writers({ signal })) {
    if (writer.$type === 'com.atproto.space.defs#repoWrite') revs.set(writer.repo, writer.repoRev)
    else revs.delete(writer.repo)
  }
  // Whoever is no longer listed has left the space, and their records with them.
  for (const did of indexed.keys()) if (!revs.has(did)) dropRepo(space, did)

  // All at once, so that several people on a slow PDS take no longer than one.
  let isComplete = true
  const outdated = [...revs].filter(([did, rev]) => indexed.get(did) !== rev)
  await Promise.all(
    outdated.map(async ([did]) => {
      try {
        await copyRepo(reader, did, AbortSignal.any([signal, AbortSignal.timeout(REPO_TIMEOUT)]))
      } catch (error) {
        logFailure('Records in a private circle could not be fetched', error)
        isComplete = false
      }
    }),
  )

  if (!isComplete) return
  db.insert(spaces)
    .values({ uri: space, revision })
    .onConflictDoUpdate({ target: spaces.uri, set: { revision } })
    .run()
}

async function copyRepo(reader: SpaceReader, repo: DidString, signal: AbortSignal): Promise<void> {
  let snapshot: SpaceReader.RepoSnapshot
  try {
    snapshot = await reader.getRepoSnapshot({ repo, signal })
  } catch (error) {
    if (error instanceof XrpcResponseError && NOTHING_TO_READ.has(error.error)) {
      dropRepo(reader.uri, repo)
      return
    }
    throw error
  }
  // No await in here, so that no request sees the repo half replaced.
  db.transaction(() => {
    dropRepo(reader.uri, repo)
    for (const { collection, rkey, record } of snapshot.records) {
      indexRecord(`${reader.uri}/${repo}/${collection}/${rkey}`, record, { replace: false })
    }
    db.insert(spaceRepos).values({ space: reader.uri, did: repo, rev: snapshot.head.rev }).run()
  })
}

function dropRepo(space: SpaceRefString, did: DidString): void {
  changed(space)
  removeAllUnder(`${space}/${did}`)
  db.delete(spaceRepos)
    .where(and(eq(spaceRepos.space, space), eq(spaceRepos.did, did)))
    .run()
}
