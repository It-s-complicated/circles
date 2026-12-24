import 'server-only'

import type { AtUriString, DidString } from '@atproto/lex'
import { and, desc, eq, inArray, not, or, sql } from 'drizzle-orm'

import { MAX_PAGES } from '@/data/limits.ts'

import type { Access, ReadableCircle } from './access.ts'
import { db } from './db/client.ts'
import { circles, memberships, posts, threads, votes } from './db/schema.ts'
import { activeOverrides, threadHas } from './moderation.ts'
import type { Person } from './people.ts'
import { people } from './people.ts'

export const PAGE_SIZE = 20
const EXCERPT_LENGTH = 280

export type Sort = 'new' | 'top'
export type CommentSort = 'top' | 'new' | 'old'

export type CircleSummary = {
  /** Handle or DID of the owner, as used in the circle's URL. */
  owner: Person
  key: string
  name: string
  description: string
  private: boolean
}

export type CircleDetail = {
  circle: CircleSummary
  /** People who follow it. A private circle can have members who don't. */
  followers: number
  isOwner: boolean
  isFollowing: boolean
}

export type ThreadSummary = {
  uri: AtUriString
  key: string
  title: string
  excerpt: string
  author: Person
  circle: CircleSummary
  publishedAt: string
  score: number
  /** 1, -1 or 0: the viewer's own vote. */
  vote: number
  commentCount: number
  pinned: boolean
  locked: boolean
  /** Hidden by the circle's owner. Anyone else gets no title, text or numbers. */
  hidden: boolean
}

export type ThreadPage = { threads: ThreadSummary[]; number: number; hasMore: boolean }

/** The first post the thread's author made in it that answers no other post. */
export const openingPost = sql`(
  select p.uri from ${posts} as p
  where p.thread_uri = ${threads.uri} and p.author_did = ${threads.authorDid} and p.reply_to is null
  order by p.created_at, p.uri limit 1
)`

/** Whether the circle's owner hid the post `p`. */
const isHiddenPost = sql`exists (
  select 1 from ${activeOverrides} as o
  where o.subject = p.uri and o.author_did = ${circles.ownerDid} and o.action = 'hide'
)`

/** Votes on a thread or its opening post, once per person: the newest counts. */
const threadScore = sql<number>`(
  select coalesce(sum(direction), 0) from (
    select direction, row_number() over (
      partition by voter_did order by created_at desc, uri desc
    ) as age
    from ${votes} where subject in (${threads.uri}, ${openingPost})
  ) where age = 1
)`.mapWith(Number)

function viewerVote(viewerDid: string | null) {
  return sql<number>`coalesce((
    select direction from ${votes}
    where subject in (${threads.uri}, ${openingPost}) and voter_did = ${viewerDid ?? ''}
    order by created_at desc, uri desc limit 1
  ), 0)`.mapWith(Number)
}

/**
 * Threads of the given circles. Hidden ones are left out, except on the page of
 * their circle, where the owner finds them to restore them, and by their URI.
 */
export async function listThreads(
  access: Access,
  readable: ReadableCircle[],
  options: { sort: Sort; page: number; pinnedFirst?: boolean; threadUri?: AtUriString },
): Promise<ThreadPage> {
  const rows = db
    .select({
      thread: threads,
      circle: circles,
      text: sql<string | null>`(
        select p.text from ${posts} as p where p.uri = ${openingPost} and not ${isHiddenPost}
      )`,
      score: threadScore.as('score'),
      vote: viewerVote(access.viewerDid),
      commentCount: sql<number>`(
        select count(*) from ${posts} as p
        where p.thread_uri = ${threads.uri} and p.uri is not ${openingPost} and not ${isHiddenPost}
      )`.mapWith(Number),
      pinned: threadHas('pin').as('pinned'),
      locked: threadHas('lock'),
      hidden: threadHas('hide').as('hidden'),
    })
    .from(threads)
    .innerJoin(circles, eq(circles.uri, threads.circleUri))
    .where(
      and(
        inArray(
          circles.uri,
          readable.map(({ uri }) => uri),
        ),
        options.threadUri ? eq(threads.uri, options.threadUri) : undefined,
        options.threadUri
          ? undefined
          : or(
              not(threadHas('hide')),
              options.pinnedFirst && access.viewerDid
                ? eq(circles.ownerDid, access.viewerDid)
                : undefined,
            ),
      ),
    )
    .orderBy(
      ...(options.pinnedFirst ? [desc(sql`pinned`)] : []),
      ...(options.sort === 'top' ? [desc(sql`score`)] : []),
      desc(threads.publishedAt),
      desc(threads.uri),
    )
    .limit(PAGE_SIZE + 1)
    .offset((options.page - 1) * PAGE_SIZE)
    .all()

  const shown = rows.slice(0, PAGE_SIZE)
  const person = await people(
    shown.flatMap(({ thread, circle }) => [thread.authorDid, circle.ownerDid]),
  )
  return {
    number: options.page,
    hasMore: rows.length > PAGE_SIZE && options.page < MAX_PAGES,
    threads: shown.map(({ thread, circle, ...row }) => {
      const isRedacted = row.hidden && circle.ownerDid !== access.viewerDid
      return {
        uri: thread.uri,
        key: thread.uri.slice(thread.uri.lastIndexOf('/') + 1),
        title: isRedacted ? '' : thread.title,
        excerpt: isRedacted ? '' : excerpt(row.text ?? ''),
        author: person(thread.authorDid),
        circle: summarize(circle, person),
        publishedAt: thread.publishedAt,
        score: isRedacted ? 0 : row.score,
        vote: isRedacted ? 0 : row.vote,
        commentCount: isRedacted ? 0 : row.commentCount,
        pinned: row.pinned,
        locked: row.locked,
        hidden: row.hidden,
      }
    }),
  }
}

export function summarize(
  circle: typeof circles.$inferSelect,
  person: (did: DidString) => Person,
): CircleSummary {
  return {
    owner: person(circle.ownerDid),
    key: circle.key,
    name: circle.name,
    description: circle.description,
    private: circle.private,
  }
}

export async function describeCircles(
  access: Access,
  readable: ReadableCircle[],
): Promise<CircleDetail[]> {
  const counts = db
    .select({
      uri: memberships.circleUri,
      followers: sql<number>`count(distinct ${memberships.did})`.mapWith(Number),
    })
    .from(memberships)
    .where(
      inArray(
        memberships.circleUri,
        readable.map(({ uri }) => uri),
      ),
    )
    .groupBy(memberships.circleUri)
    .all()
  const followers = new Map(counts.map((row) => [row.uri, row.followers]))
  const mine = new Set(followed(access, readable))
  const person = await people(readable.map(({ ownerDid }) => ownerDid))
  return readable.map((circle) => ({
    circle: summarize(circle, person),
    followers: followers.get(circle.uri) ?? 0,
    isOwner: circle.ownerDid === access.viewerDid,
    isFollowing: mine.has(circle),
  }))
}

/** The given circles that the viewer follows. */
export function followed(access: Access, readable: ReadableCircle[]): ReadableCircle[] {
  if (!access.viewerDid) return []
  const rows = db
    .select({ uri: memberships.circleUri })
    .from(memberships)
    .where(eq(memberships.did, access.viewerDid))
    .all()
  const uris = new Set(rows.map(({ uri }) => uri))
  return readable.filter(({ uri }) => uris.has(uri))
}

function excerpt(text: string): string {
  const flat = text.replaceAll(/\s+/g, ' ').trim()
  if (flat.length <= EXCERPT_LENGTH) return flat
  const lastSpace = flat.lastIndexOf(' ', EXCERPT_LENGTH)
  return `${flat.slice(0, lastSpace > 0 ? lastSpace : EXCERPT_LENGTH)}…`
}
