import 'server-only'

import type { AtUriString, LexMap } from '@atproto/lex'
import { isDidString } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { AtUri, SpaceRef } from '@atproto/syntax'
import { and, eq, gt, like, lt, or } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

import * as garden from '@/lexicons/garden.ts'

import { db } from '../db/client.ts'
import {
  circles,
  memberships,
  overrides,
  posts,
  spaceMembers,
  threads,
  votes,
} from '../db/schema.ts'

const { group, override, post, recommend, subscription, thread } = garden.msg
/** A reader or writer of a space, by their DID. Kept by the PDS of the space's owner. */
const MEMBER = 'com.atproto.memberspace.member'

/** The record types that people write. */
export const INDEXED_COLLECTIONS = [group, thread, post, recommend, subscription, override].map(
  ({ $type }) => $type,
)

type RecordTable =
  | typeof threads
  | typeof posts
  | typeof votes
  | typeof memberships
  | typeof overrides
  | typeof spaceMembers

const tables: Record<string, RecordTable | undefined> = {
  [thread.$type]: threads,
  [post.$type]: posts,
  [recommend.$type]: votes,
  [subscription.$type]: memberships,
  [override.$type]: overrides,
  [MEMBER]: spaceMembers,
}

/**
 * Copies one record into the index, replacing an earlier version of it.
 * Records that don't match their schema, or that point out of the place they
 * were written in, are left out.
 */
export function indexRecord(uri: AtUriString, record: LexMap): void {
  removeRecord(uri)

  const { authorDid, collection, isSpace, rkey, spaceRef } = parseUri(uri)
  if (!authorDid) return
  /** Public records may only point at public records, and space records within their space. */
  const staysHere = (target: string): target is AtUriString =>
    target.startsWith(spaceRef ? `${spaceRef.toString()}/` : 'at://')

  /** A space is one circle, so its records belong to it whichever way they name it. */
  const circleOf = (groupUri: string) =>
    spaceRef?.toString() ?? (staysHere(groupUri) ? groupUri : undefined)

  if (collection === group.$type) {
    const parsed = group.$safeParse(record)
    // In a space, only the authority can say what the circle is called.
    if (!parsed.success || (spaceRef && spaceRef.spaceDid !== authorDid)) return
    const circle = {
      uri: spaceRef?.toString() ?? uri,
      groupUri: uri,
      ownerDid: authorDid,
      key: spaceRef?.skey ?? rkey,
      private: isSpace,
      name: parsed.value.name,
      description: parsed.value.description ?? '',
    }
    db.insert(circles).values(circle).onConflictDoUpdate({ target: circles.uri, set: circle }).run()
  } else if (collection === thread.$type) {
    const parsed = thread.$safeParse(record)
    const circleUri = parsed.success && circleOf(parsed.value.group)
    if (!circleUri) return
    db.insert(threads)
      .values({
        uri,
        circleUri,
        authorDid,
        title: parsed.value.title,
        publishedAt: timestamp(parsed.value.publishedAt),
      })
      .run()
  } else if (collection === post.$type) {
    const parsed = post.$safeParse(record)
    if (!parsed.success || !staysHere(parsed.value.thread)) return
    const { replyTo } = parsed.value
    db.insert(posts)
      .values({
        uri,
        threadUri: parsed.value.thread,
        replyTo: replyTo && staysHere(replyTo) ? replyTo : null,
        authorDid,
        text: parsed.value.textContent,
        createdAt: timestamp(parsed.value.createdAt),
      })
      .run()
  } else if (collection === recommend.$type) {
    const parsed = recommend.$safeParse(record)
    if (!parsed.success || !staysHere(parsed.value.subject)) return
    db.insert(votes)
      .values({
        uri,
        subject: parsed.value.subject,
        voterDid: authorDid,
        direction: parsed.value.direction === 'down' ? -1 : 1,
        createdAt: timestamp(parsed.value.createdAt),
      })
      .run()
  } else if (collection === subscription.$type) {
    const parsed = subscription.$safeParse(record)
    // Following a single thread is not joining the circle.
    if (!parsed.success || parsed.value.thread) return
    const circleUri = circleOf(parsed.value.group)
    if (circleUri) db.insert(memberships).values({ uri, circleUri, did: authorDid }).run()
  } else if (collection === override.$type) {
    const parsed = override.$safeParse(record)
    if (!parsed.success || !staysHere(parsed.value.subject)) return
    const { subject, action, until, createdAt } = parsed.value
    db.insert(overrides)
      .values({
        uri,
        subject,
        authorDid,
        action,
        until: until && timestamp(until),
        createdAt: timestamp(createdAt),
      })
      .run()
  } else if (collection === MEMBER) {
    // From anyone but the owner it means nothing: they could put themselves on the list.
    if (spaceRef?.spaceDid !== authorDid || record.read !== true || !isDidString(rkey)) return
    db.insert(spaceMembers).values({ uri, space: spaceRef.toString(), did: rkey }).run()
  }
}

export function removeRecord(uri: AtUriString): void {
  const { collection } = parseUri(uri)
  if (collection === group.$type) db.delete(circles).where(eq(circles.groupUri, uri)).run()
  const table = tables[collection]
  if (table) db.delete(table).where(eq(table.uri, uri)).run()
}

/**
 * Forgets everything under a repo or space: `at://{did}`,
 * `at:space/{did}/{type}/{key}` or one account's part of it.
 */
export function removeAllUnder(prefix: string): void {
  db.delete(circles).where(under(circles.groupUri, prefix)).run()
  for (const table of [threads, posts, votes, memberships, overrides, spaceMembers]) {
    db.delete(table).where(under(table.uri, prefix)).run()
  }
}

/** Forgets everything from public repos, and keeps what is in spaces. */
export function removePublicRecords(): void {
  db.delete(circles).where(like(circles.groupUri, 'at://%')).run()
  for (const table of [threads, posts, votes, memberships, overrides]) {
    db.delete(table).where(like(table.uri, 'at://%')).run()
  }
}

/** Matches `prefix` itself and `prefix/…`: "0" is the character after "/". */
function under(column: SQLiteColumn, prefix: string) {
  return or(eq(column, prefix), and(gt(column, `${prefix}/`), lt(column, `${prefix}0`)))
}

export const isSpaceUri = (uri: string): uri is SpaceRefString => uri.startsWith('at:space/')

function parseUri(uri: AtUriString) {
  const parsed = new AtUri(uri)
  return {
    authorDid: parsed.authorDid,
    collection: parsed.collection,
    rkey: parsed.rkey,
    isSpace: parsed.isSpace,
    spaceRef: parsed.isSpace ? SpaceRef.for(uri) : undefined,
  }
}

/** One format, so that text order is time order. */
function timestamp(datetime: string): string {
  return new Date(datetime).toISOString()
}
