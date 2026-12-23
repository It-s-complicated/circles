import 'server-only'

import type { DidString } from '@atproto/lex'
import { XrpcResponseError } from '@atproto/lex'
import type { SpaceReader, SpaceRefString } from '@atproto/lex-space'
import { and, eq } from 'drizzle-orm'

import { db } from '../db/client.ts'
import { spaceHints, spaceRepos, spaces } from '../db/schema.ts'
import { indexRecord, removeAllUnder } from './records.ts'

/** What a PDS answers for a repo that is empty, or whose account is switched off. */
const NOTHING_TO_READ = new Set([
  'RepoNotFound',
  'RepoTakendown',
  'RepoSuspended',
  'RepoDeactivated',
])

const running = new Map<string, Promise<void>>()

export function isIndexed(space: SpaceRefString, revision: string): boolean {
  const row = db.select().from(spaces).where(eq(spaces.uri, space)).get()
  return row?.revision === revision
}

/**
 * Copies whatever changed in a space into the index, reading with a credential
 * that the viewer was just granted. One at a time per space.
 */
export async function syncSpace(reader: SpaceReader, revision: string): Promise<void> {
  const previous = running.get(reader.uri)
  const current = (async () => {
    // Whoever started that one reports its failure.
    await previous?.catch(() => {})
    if (!isIndexed(reader.uri, revision)) await copyChanges(reader, revision)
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
  removeAllUnder(uri)
  db.delete(spaceRepos).where(eq(spaceRepos.space, uri)).run()
  db.delete(spaceHints).where(eq(spaceHints.space, uri)).run()
  db.delete(spaces).where(eq(spaces.uri, uri)).run()
}

async function copyChanges(reader: SpaceReader, revision: string): Promise<void> {
  const space = reader.uri
  const indexed = new Map(
    db
      .select()
      .from(spaceRepos)
      .where(eq(spaceRepos.space, space))
      .all()
      .map(({ did, rev }) => [did, rev]),
  )

  let failure: unknown
  for await (const writer of reader.writers()) {
    if (writer.$type !== 'com.atproto.space.defs#repoWrite') continue
    const isCurrent = indexed.get(writer.repo) === writer.repoRev
    indexed.delete(writer.repo)
    if (isCurrent) continue
    try {
      await copyRepo(reader, writer.repo)
    } catch (error) {
      // One unreachable PDS shouldn't keep everyone else's posts out.
      failure = error
    }
  }
  // Whoever is no longer listed has left the space, and their records with them.
  for (const did of indexed.keys()) dropRepo(space, did)

  // Without this row the next visit tries again.
  if (failure) throw failure
  db.insert(spaces)
    .values({ uri: space, revision })
    .onConflictDoUpdate({ target: spaces.uri, set: { revision } })
    .run()
}

async function copyRepo(reader: SpaceReader, repo: DidString): Promise<void> {
  let snapshot: SpaceReader.RepoSnapshot
  try {
    snapshot = await reader.getRepoSnapshot({ repo })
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
      indexRecord(`${reader.uri}/${repo}/${collection}/${rkey}`, record)
    }
    db.insert(spaceRepos).values({ space: reader.uri, did: repo, rev: snapshot.head.rev }).run()
  })
}

function dropRepo(space: SpaceRefString, did: DidString): void {
  removeAllUnder(`${space}/${did}`)
  db.delete(spaceRepos)
    .where(and(eq(spaceRepos.space, space), eq(spaceRepos.did, did)))
    .run()
}
