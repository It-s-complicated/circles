import 'server-only'

import type { DidString } from '@atproto/lex'
import { respond } from '@solidjs/web'
import * as v from 'valibot'

import type { CircleAddress, ThreadAddress } from '@/data/address.ts'
import * as input from '@/data/input.ts'

import type { Access, ReadableCircle } from './access.ts'
import type { FoundThread } from './lookup.ts'
import { findCircle, findThread } from './lookup.ts'
import { currentAccess } from './request.ts'
import type { Comment, ThreadDetail } from './thread.ts'

/** Parses a form, or answers with a message for each field that needs fixing. */
export function parseForm<Schema extends v.GenericSchema>(
  schema: Schema,
  form: FormData,
): v.InferOutput<Schema> {
  const parsed = v.safeParse(schema, Object.fromEntries(form))
  if (parsed.success) return parsed.output
  const issues: Record<string, string> = {}
  for (const issue of parsed.issues) issues[v.getDotPath(issue) ?? 'form'] ??= issue.message
  throw respond(issues, { status: 400 })
}

export function formError(message: string) {
  return respond({ form: message }, { status: 400 })
}

/** The one answer for a circle or thread that is missing, or that the viewer can't read. */
export function notFound() {
  return respond({ form: 'This is no longer available' }, { status: 404 })
}

export async function requireCircle(address: CircleAddress): Promise<ReadableCircle> {
  const access = requireViewer()
  const circle = await findCircle(access, v.parse(input.CircleAddress, address))
  if (!circle) throw notFound()
  return circle
}

export async function requireOwnPrivateCircle(address: CircleAddress): Promise<ReadableCircle> {
  const circle = await requireCircle(address)
  if (!circle.private || circle.ownerDid !== currentAccess().viewerDid) throw notFound()
  return circle
}

async function requireAnyThread(address: ThreadAddress): Promise<FoundThread> {
  const access = requireViewer()
  const target = v.parse(input.ThreadAddress, address)
  const found = await access.read(() => findThread(access, target, 'top'))
  if (!found) throw notFound()
  return found
}

/** A thread that people can write in and vote on, so none that is hidden. */
export async function requireThread(address: ThreadAddress): Promise<FoundThread> {
  const found = await requireAnyThread(address)
  if (found.detail.thread.hidden) throw notFound()
  return found
}

/** A thread in a circle of the viewer's own. */
export async function requireOwnThread(address: ThreadAddress): Promise<FoundThread> {
  const found = await requireAnyThread(address)
  if (found.circle.ownerDid !== currentAccess().viewerDid) throw notFound()
  return found
}

/** Finds a comment in the thread that people can answer and vote on. */
export function requireComment(detail: ThreadDetail, uri: string): Comment {
  const comment = findComment(detail, uri)
  if (comment?.status !== 'shown') throw notFound()
  return comment
}

/** Finds a comment in the thread or its opening post, also when it's hidden. */
export function requirePost(detail: ThreadDetail, uri: string) {
  if (detail.opening?.uri === uri) return detail.opening
  const comment = findComment(detail, uri)
  if (!comment || comment.status === 'unavailable') throw notFound()
  return { uri: comment.uri, hidden: comment.status === 'hidden' }
}

function findComment(detail: ThreadDetail, uri: string): Comment | undefined {
  const find = (comments: Comment[]): Comment | undefined => {
    for (const comment of comments) {
      const found = comment.uri === uri ? comment : find(comment.replies)
      if (found) return found
    }
    return undefined
  }
  return find(detail.comments)
}

export function requireViewer(): Access & { viewerDid: DidString } {
  const access = currentAccess()
  if (!isSignedIn(access)) throw respond({ form: 'Sign in first' }, { status: 401 })
  return access
}

const isSignedIn = (access: Access): access is Access & { viewerDid: DidString } =>
  access.viewerDid !== null
