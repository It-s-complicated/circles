import 'server-only'

import type { AtUriString, DidString } from '@atproto/lex'
import { asc, eq, sql } from 'drizzle-orm'

import * as garden from '@/lexicons/garden.ts'

import type { Access, ReadableCircle } from './access.ts'
import { db } from './db/client.ts'
import { posts, threads, votes } from './db/schema.ts'
import type { CommentSort, ThreadSummary } from './feeds.ts'
import { listThreads } from './feeds.ts'
import { activeOverrides } from './moderation.ts'
import type { Person } from './people.ts'
import { people } from './people.ts'

/** Deeper replies than this are listed flat: there is no room left to indent them. */
const MAX_DEPTH = 7

export type Comment = {
  /** Only tells it from the other comments when it's hidden and the viewer isn't the owner. */
  uri: AtUriString
  key: string
  /** Null when there is nothing to show: no longer available, or hidden and the viewer isn't the owner. */
  content: { author: Person; text: string; createdAt: string; score: number; vote: number } | null
  status: 'shown' | 'hidden' | 'unavailable'
  /** Set on replies below the deepest level, which are listed next to the comment they answer. */
  replyingTo: Person | null
  replies: Comment[]
}

export type ThreadDetail = {
  thread: ThreadSummary
  /** The opening post, without its text if it's hidden from the viewer. Other apps may write none. */
  opening: { uri: AtUriString; text: string | null; hidden: boolean } | null
  comments: Comment[]
}

/**
 * A thread with its comments, or null if it isn't in this circle. Of what the
 * circle's owner hid, anyone else only learns that it was hidden.
 */
export async function readThread(
  access: Access,
  circle: ReadableCircle,
  threadUri: AtUriString,
  sort: CommentSort,
): Promise<ThreadDetail | null> {
  const page = await listThreads(access, [circle], { sort: 'new', page: 1, threadUri })
  const [thread] = page.threads
  if (!thread) return null
  const isOwner = circle.ownerDid === access.viewerDid
  if (thread.hidden && !isOwner) return { thread, opening: null, comments: [] }

  const rows = db
    .select({
      post: posts,
      score: sql<number>`(
        select coalesce(sum(direction), 0) from (
          select direction, row_number() over (
            partition by voter_did order by created_at desc, uri desc
          ) as age
          from ${votes} where subject = ${posts.uri}
        ) where age = 1
      )`.mapWith(Number),
      vote: sql<number>`coalesce((
        select direction from ${votes}
        where subject = ${posts.uri} and voter_did = ${access.viewerDid ?? ''}
        order by created_at desc, uri desc limit 1
      ), 0)`.mapWith(Number),
      hidden: sql<boolean>`exists (
        select 1 from ${activeOverrides} as o
        where o.subject = ${posts.uri} and o.author_did = ${circle.ownerDid} and o.action = 'hide'
      )`.mapWith(Boolean),
    })
    .from(posts)
    // Also makes Drizzle write `posts.uri` in the subqueries above, not just `uri`.
    .innerJoin(threads, eq(threads.uri, posts.threadUri))
    .where(eq(posts.threadUri, threadUri))
    .orderBy(asc(posts.createdAt), asc(posts.uri))
    .all()

  const opening = rows.find(
    ({ post }) => post.replyTo === null && post.authorDid === thread.author.did,
  )
  const person = await people(rows.map(({ post }) => post.authorDid))

  const answers = Map.groupBy(
    rows.filter((row) => row !== opening),
    ({ post }) => (post.replyTo === opening?.post.uri ? null : post.replyTo),
  )
  const known = new Set(rows.map(({ post }) => post.uri))
  const top: Comment[] = []
  // Walks down from the top level without recursion, so that a long chain of
  // replies can't exhaust the stack, and replies that answer each other in a
  // circle are never reached.
  const todo = (answers.get(null) ?? []).map((row) => ({
    row,
    siblings: top,
    depth: 1,
    to: null as DidString | null,
  }))
  for (const [uri, replies] of answers) {
    if (uri === null || known.has(uri)) continue
    // The answered post was deleted, or its author left the circle.
    const missing: Comment = {
      uri,
      key: '',
      status: 'unavailable',
      content: null,
      replyingTo: null,
      replies: [],
    }
    top.push(missing)
    for (const row of replies) todo.push({ row, siblings: missing.replies, depth: 2, to: null })
  }
  for (let item = todo.pop(); item; item = todo.pop()) {
    const { post, score, vote, hidden } = item.row
    const isRedacted = hidden && !isOwner
    const comment: Comment = {
      // The real one names the author.
      uri: isRedacted
        ? `at://hidden.invalid/${garden.msg.post.$type}/${rows.indexOf(item.row)}`
        : post.uri,
      key: isRedacted ? '' : post.uri.slice(post.uri.lastIndexOf('/') + 1),
      status: hidden ? 'hidden' : 'shown',
      content: isRedacted
        ? null
        : {
            author: person(post.authorDid),
            text: post.text,
            createdAt: post.createdAt,
            score,
            vote,
          },
      replyingTo: item.to === null ? null : person(item.to),
      replies: [],
    }
    item.siblings.push(comment)
    const isDeepest = item.depth >= MAX_DEPTH
    for (const row of answers.get(post.uri) ?? []) {
      todo.push({
        row,
        siblings: isDeepest ? item.siblings : comment.replies,
        depth: isDeepest ? item.depth : item.depth + 1,
        to: isDeepest && comment.content ? post.authorDid : null,
      })
    }
  }

  return {
    thread,
    opening: opening
      ? {
          uri: opening.post.uri,
          text: opening.hidden && !isOwner ? null : opening.post.text,
          hidden: opening.hidden,
        }
      : null,
    comments: sortComments(top, sort),
  }
}

/** The same order at every level. Of two comments with the same score, the older one comes first. */
function sortComments(comments: Comment[], sort: CommentSort): Comment[] {
  const time = (comment: Comment) => comment.content?.createdAt ?? ''
  const score = (comment: Comment) => comment.content?.score ?? 0
  const age = (a: Comment, b: Comment) => time(a).localeCompare(time(b))
  const compare = {
    top: (a: Comment, b: Comment) => score(b) - score(a) || age(a, b),
    new: (a: Comment, b: Comment) => age(b, a),
    old: age,
  }[sort]
  return comments
    .toSorted(compare)
    .map((comment) => ({ ...comment, replies: sortComments(comment.replies, sort) }))
}
