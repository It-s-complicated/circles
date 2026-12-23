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

/**
 * The one answer for a circle or thread that is missing, or that the viewer
 * can't read. Makes the open page load its data again, which then says so too.
 */
function notFound() {
  return respond({ form: 'This is no longer available' }, { status: 404, revalidate: '*' })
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

export async function requireThread(address: ThreadAddress): Promise<FoundThread> {
  const access = requireViewer()
  const target = v.parse(input.ThreadAddress, address)
  const found = await access.read(() => findThread(access, target, 'new'))
  if (!found) throw notFound()
  return found
}

/** Finds a visible comment in the thread. */
export function requireComment(detail: ThreadDetail, uri: string): Comment {
  const find = (comments: Comment[]): Comment | undefined => {
    for (const comment of comments) {
      const found = comment.uri === uri ? comment : find(comment.replies)
      if (found) return found
    }
    return undefined
  }
  const comment = find(detail.comments)
  if (comment?.status !== 'shown') throw notFound()
  return comment
}

export function requireViewer(): Access & { viewerDid: DidString } {
  const access = currentAccess()
  if (!isSignedIn(access)) throw respond({ form: 'Sign in first' }, { status: 401 })
  return access
}

const isSignedIn = (access: Access): access is Access & { viewerDid: DidString } =>
  access.viewerDid !== null
