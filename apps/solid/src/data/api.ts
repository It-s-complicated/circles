// Every function here is an HTTP endpoint that anyone can call with anything.
// Each one parses its input, and reads circles through `currentAccess()`.
// Pages use them through the queries and actions in circles.ts.
import { redirect, respond } from '@solidjs/web'
import type { DidString } from '@atproto/lex'
import { isDidString } from '@atproto/lex'
import * as v from 'valibot'

import type { CircleDetail, CircleSummary, ThreadPage } from '../server/feeds.ts'
import { describeCircles, followed, listThreads, summarize } from '../server/feeds.ts'
import {
  formError,
  parseForm,
  notFound,
  requireAnyComment,
  requireCircle,
  requireComment,
  requireOwnPrivateCircle,
  requireOwnThread,
  requireThread,
  requireViewer,
} from '../server/forms.ts'
import { findCircle, findThread } from '../server/lookup.ts'
import type { Person } from '../server/people.ts'
import { currentDid, people } from '../server/people.ts'
import { currentAccess, read } from '../server/request.ts'
import type { ThreadDetail } from '../server/thread.ts'
import {
  addMember,
  createCircle,
  createComment,
  createThread,
  listMembers,
  moderate,
  removeMember,
  setFollowing,
  setVote,
} from '../server/write.ts'
import type { CircleAddress, ThreadAddress } from './address.ts'
import { circlePath, threadPath } from './address.ts'
import * as input from './input.ts'

export type Viewer = {
  person: Person
  /** Circles for the sidebar: followed ones, and every private one they can read. */
  circles: CircleSummary[]
}

export type CirclePage = CircleDetail & { threads: ThreadPage }

export type ThreadView = ThreadDetail & { circle: CircleDetail }

/** Messages by field name. `form` is about the whole form. */
export type Issues = Record<string, string>

export async function loadViewer(): Promise<Viewer | null> {
  'use server'
  return read(async (access) => {
    if (!access.viewerDid) return null
    const privateCircles = await access.privateCircles()
    const circles = [...followed(access, access.publicCircles()), ...privateCircles]
    const person = await people([access.viewerDid, ...circles.map(({ ownerDid }) => ownerDid)])
    return {
      person: person(access.viewerDid),
      circles: circles.map((circle) => summarize(circle, person)),
    }
  })
}

/** Threads from the circles the viewer follows, or from every public one. */
export async function loadFeed(
  scope: 'followed' | 'public',
  sort: string,
  page: number,
): Promise<ThreadPage> {
  'use server'
  return read(async (access) => {
    const circles =
      scope === 'followed'
        ? followed(access, [...access.publicCircles(), ...(await access.privateCircles())])
        : access.publicCircles()
    return listThreads(access, circles, {
      sort: v.parse(input.Sort, sort),
      page: v.parse(input.Page, page),
    })
  })
}

/** Every public circle, and the private ones the viewer can read. */
export async function loadCircles(): Promise<CircleDetail[]> {
  'use server'
  return read(async (access) => {
    return describeCircles(access, [...(await access.privateCircles()), ...access.publicCircles()])
  })
}

export async function loadCircle(address: CircleAddress): Promise<CircleDetail | null> {
  'use server'
  return read(async (access) => {
    const circle = await findCircle(access, v.parse(input.CircleAddress, address))
    if (!circle) return null
    const [detail] = await describeCircles(access, [circle])
    return detail ?? null
  })
}

/** A circle with its threads. */
export async function loadCirclePage(
  address: CircleAddress,
  sort: string,
  page: number,
): Promise<CirclePage | null> {
  'use server'
  return read(async (access) => {
    const circle = await findCircle(access, v.parse(input.CircleAddress, address))
    if (!circle) return null
    const [detail] = await describeCircles(access, [circle])
    const threads = await listThreads(access, [circle], {
      sort: v.parse(input.Sort, sort),
      page: v.parse(input.Page, page),
      pinnedFirst: true,
    })
    return { ...detail!, threads }
  })
}

export async function loadThread(address: ThreadAddress, sort: string): Promise<ThreadView | null> {
  'use server'
  return read(async (access) => {
    const found = await findThread(
      access,
      v.parse(input.ThreadAddress, address),
      v.parse(input.CommentSort, sort),
    )
    if (!found) return null
    const [circle] = await describeCircles(access, [found.circle])
    return { ...found.detail, circle: circle! }
  })
}

/** The member list of a private circle, for its owner only. Null for everyone else. */
export async function loadMembers(address: CircleAddress): Promise<Person[] | null> {
  'use server'
  return read(async (access) => {
    const circle = await findCircle(access, v.parse(input.CircleAddress, address))
    if (!circle?.private || circle.ownerDid !== access.viewerDid) return null
    const dids = await listMembers(access, circle)
    const person = await people(dids)
    return dids.map((did) => person(did))
  })
}

/** The viewer as a page address names them. */
async function viewerOf(viewerDid: DidString): Promise<Person> {
  const person = await people([viewerDid])
  return person(viewerDid)
}

export async function submitCircle(form: FormData): Promise<void> {
  'use server'
  const access = requireViewer()
  const { name, description, visibility } = parseForm(input.NewCircle, form)
  const isPrivate = visibility === 'private'
  const key = await createCircle(access, { name, description, private: isPrivate })
  const owner = await viewerOf(access.viewerDid)
  throw redirect(circlePath({ owner, key, private: isPrivate }))
}

export async function submitThread(address: CircleAddress, form: FormData): Promise<void> {
  'use server'
  const circle = await requireCircle(address)
  const values = parseForm(input.NewThread, form)
  const access = requireViewer()
  const key = await createThread(access, circle, values)
  const person = await people([circle.ownerDid])
  throw redirect(
    threadPath({
      circle: { owner: person(circle.ownerDid), key: circle.key, private: circle.private },
      author: await viewerOf(access.viewerDid),
      key,
    }),
  )
}

/** Answers a comment, or the thread itself when `replyTo` is null. */
export async function submitComment(
  address: ThreadAddress,
  replyTo: string | null,
  form: FormData,
): Promise<void> {
  'use server'
  const { text } = parseForm(input.NewComment, form)
  const { circle, detail } = await requireThread(address)
  const access = currentAccess()
  if (detail.thread.locked && circle.ownerDid !== access.viewerDid) {
    throw formError('This thread is locked')
  }
  await createComment(access, circle, detail, {
    replyTo: replyTo === null ? null : requireComment(detail, replyTo).uri,
    text,
  })
}

export async function submitFollow(address: CircleAddress, shouldFollow: boolean): Promise<void> {
  'use server'
  await setFollowing(
    currentAccess(),
    await requireCircle(address),
    v.parse(v.boolean(), shouldFollow),
  )
}

/** Votes on a comment, or on the thread itself when `comment` is null. */
export async function submitVote(
  address: ThreadAddress,
  comment: string | null,
  direction: number,
): Promise<void> {
  'use server'
  const { circle, detail } = await requireThread(address)
  const access = currentAccess()
  const vote = v.parse(input.Direction, direction)
  if (comment !== null) {
    await setVote(access, circle, requireComment(detail, comment).uri, [], vote)
    return
  }
  // Other apps may have put the vote on the opening post (see docs/architecture.md).
  const { thread, opening } = detail
  await setVote(access, circle, thread.uri, opening ? [opening.uri] : [], vote)
}

/** Applies a decision of the circle's owner to a comment, or to the thread itself when `comment` is null. */
export async function submitModeration(
  address: ThreadAddress,
  comment: string | null,
  action: string,
): Promise<void> {
  'use server'
  const { circle, detail } = await requireOwnThread(address)
  const decision = v.parse(input.Moderation, action)
  const { thread } = detail
  const target = comment === null ? null : requireAnyComment(detail, comment)
  // Only a thread can be locked or pinned.
  if (target && decision !== 'hide' && decision !== 'unhide') throw notFound()
  const isHidden = target ? target.status === 'hidden' : thread.hidden
  const isInEffect = {
    hide: isHidden,
    unhide: !isHidden,
    lock: thread.locked,
    unlock: !thread.locked,
    pin: thread.pinned,
    unpin: !thread.pinned,
  }
  if (isInEffect[decision]) return
  await moderate(currentAccess(), circle, target?.uri ?? thread.uri, decision)
}

export async function submitMember(address: CircleAddress, form: FormData): Promise<void> {
  'use server'
  const { handle } = parseForm(input.Member, form)
  const circle = await requireOwnPrivateCircle(address)
  const did = await currentDid(handle.replace(/^@/, ''))
  if (!did) throw respond({ handle: 'No account has that handle' }, { status: 400 })
  if (did === circle.ownerDid) {
    throw respond({ handle: 'You own this circle, so you are already in it' }, { status: 400 })
  }
  await addMember(currentAccess(), circle, did)
}

export async function submitMemberRemoval(address: CircleAddress, member: string): Promise<void> {
  'use server'
  const circle = await requireOwnPrivateCircle(address)
  // Always by DID, as the member list has it: a handle may belong to someone else by now.
  const did = v.parse(v.custom<DidString>(isDidString), member)
  await removeMember(currentAccess(), circle, did)
}
