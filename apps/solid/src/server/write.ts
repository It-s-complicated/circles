import 'server-only'

import { TID } from '@atproto/common-web'
import type { AtUriString, DidString } from '@atproto/lex'
import { Client, currentDatetimeString } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { MemberspacePolicyManager, memberspace, SpaceManager } from '@atproto/lex-space'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { env } from 'virtual:solid-env/server'

import type { Moderation } from '@/data/input.ts'
import type { CircleRepo, RecordWrite } from '@/atproto/circle-repo.ts'
import { publicRepo, spaceRepo } from '@/atproto/circle-repo.ts'
import * as de from '@/lexicons/de.ts'
import * as garden from '@/lexicons/garden.ts'

import type { Access, ReadableCircle } from './access.ts'
import { db } from './db/client.ts'
import { memberships, spaceHints, votes } from './db/schema.ts'
import { hint } from './discover.ts'
import { commitIndexed } from './index/public.ts'
import { isSpaceUri } from './index/records.ts'
import { noteWrite } from './index/updates.ts'
import { spaces } from './network.ts'
import type { ThreadDetail } from './thread.ts'

const { group, override, post, recommend, subscription, thread } = garden.msg
const circleSpace = de.einzelmensch.circles.circle

/** Writes to the viewer's own repo in a circle, and waits until the index has it. */
async function write(
  access: Access,
  space: SpaceRefString | null,
  build: (repo: CircleRepo) => RecordWrite[],
): Promise<void> {
  const agent = await access.agent()
  const repo = space
    ? spaceRepo(spaces.openSpace(circleSpace, space, { agent }))
    : publicRepo(new Client(agent))
  const { rev } = await repo.write(build(repo))
  if (space) noteWrite(space)
  if (rev) await commitIndexed(agent.did, rev)
}

const spaceOf = ({ uri }: ReadableCircle) => (isSpaceUri(uri) ? uri : null)

/** Creates a circle that its creator follows. Returns its key. */
export async function createCircle(
  access: Access,
  input: { name: string; description: string; private: boolean },
): Promise<string> {
  const key = TID.nextStr()
  const agent = await access.agent()
  let space: SpaceRefString | null = null
  if (input.private) {
    // Members can see each other, and the PDS says so when the list changes.
    const policy = memberspace.policy.$build({ publishMembers: true })
    const created = await spaces.createSpace(agent, circleSpace, { skey: key, policy })
    space = created.uri
    hint(agent.did, space)
  }
  await write(access, space, (repo) => [
    {
      action: 'create',
      collection: group.$type,
      rkey: key,
      value: group.$build({
        // Required by the lexicon. The same for every circle, so it gives nothing away.
        url: env.APP_ORIGIN,
        name: input.name,
        ...(input.description && { description: input.description }),
      }),
    },
    follow(repo.uri(group.$type, key)),
  ])
  return key
}

function follow(groupUri: AtUriString): RecordWrite {
  return {
    action: 'create',
    collection: subscription.$type,
    rkey: TID.nextStr(),
    value: subscription.$build({ group: groupUri, createdAt: currentDatetimeString() }),
  }
}

export async function setFollowing(
  access: Access,
  circle: ReadableCircle,
  shouldFollow: boolean,
): Promise<void> {
  const { did } = await access.agent()
  const existing = db
    .select({ uri: memberships.uri })
    .from(memberships)
    .where(and(eq(memberships.circleUri, circle.uri), eq(memberships.did, did)))
    .all()
  if (shouldFollow === existing.length > 0) return
  await write(access, spaceOf(circle), () =>
    shouldFollow
      ? [follow(circle.groupUri)]
      : existing.map(({ uri }) => remove(subscription.$type, uri)),
  )
}

/** Starts a thread: its title and opening post in one commit. Returns the thread's key. */
export async function createThread(
  access: Access,
  circle: ReadableCircle,
  input: { title: string; text: string },
): Promise<string> {
  const key = TID.nextStr()
  const now = currentDatetimeString()
  await write(access, spaceOf(circle), (repo) => [
    {
      action: 'create',
      collection: thread.$type,
      rkey: key,
      value: thread.$build({
        group: circle.groupUri,
        title: input.title,
        publishedAt: now,
      }),
    },
    {
      action: 'create',
      collection: post.$type,
      rkey: TID.nextStr(),
      value: post.$build({
        thread: repo.uri(thread.$type, key),
        textContent: input.text,
        createdAt: now,
      }),
    },
  ])
  return key
}

/** Answers a thread, or one of its comments. The caller made sure that `detail` is in `circle`. */
export async function createComment(
  access: Access,
  circle: ReadableCircle,
  detail: ThreadDetail,
  input: { replyTo: AtUriString | null; text: string },
): Promise<void> {
  const replyTo = input.replyTo ?? detail.opening?.uri
  await write(access, spaceOf(circle), () => [
    {
      action: 'create',
      collection: post.$type,
      rkey: TID.nextStr(),
      value: post.$build({
        thread: detail.thread.uri,
        ...(replyTo && { replyTo: replyTo }),
        textContent: input.text,
        createdAt: currentDatetimeString(),
      }),
    },
  ])
}

/**
 * Sets the viewer's vote on a thread or comment: 1, -1, or 0 to withdraw it.
 * `alsoOn` are other records whose votes count as votes on the same thing.
 * Changes an existing record in place, as the lexicon asks.
 */
export async function setVote(
  access: Access,
  circle: ReadableCircle,
  subject: AtUriString,
  alsoOn: AtUriString[],
  direction: number,
): Promise<void> {
  const { did } = await access.agent()
  const [newest, ...older] = db
    .select()
    .from(votes)
    .where(and(inArray(votes.subject, [subject, ...alsoOn]), eq(votes.voterDid, did)))
    .orderBy(desc(votes.createdAt), desc(votes.uri))
    .all()
  if ((newest?.direction ?? 0) === direction) return

  const writes = older.map(({ uri }) => remove(recommend.$type, uri))
  if (direction === 0) {
    if (newest) writes.push(remove(recommend.$type, newest.uri))
  } else {
    writes.push({
      action: newest ? 'update' : 'create',
      collection: recommend.$type,
      rkey: newest ? keyOf(newest.uri) : TID.nextStr(),
      value: recommend.$build({
        subject: newest?.subject ?? subject,
        direction: direction === 1 ? 'up' : 'down',
        createdAt: currentDatetimeString(),
      }),
    })
  }
  await write(access, spaceOf(circle), () => writes)
}

/**
 * Writes down a decision about a thread or comment in the circle. The caller made
 * sure that the viewer owns the circle: from anyone else the record means nothing.
 */
export async function moderate(
  access: Access,
  circle: ReadableCircle,
  subject: AtUriString,
  action: Moderation,
): Promise<void> {
  const { did } = await access.agent()
  await write(access, spaceOf(circle), () => [
    {
      action: 'create',
      collection: override.$type,
      rkey: TID.nextStr(),
      value: override.$build({ subject, action, actor: did, createdAt: currentDatetimeString() }),
    },
  ])
}

/** The member list, from the space host. Only the owner can ask. */
export async function listMembers(access: Access, circle: ReadableCircle): Promise<DidString[]> {
  const manager = await manage(access, circle)
  const dids: DidString[] = []
  for await (const { did } of manager.members()) dids.push(did)
  return dids
}

export async function addMember(
  access: Access,
  circle: ReadableCircle,
  did: DidString,
): Promise<void> {
  const manager = await manage(access, circle)
  await manager.putMembers([{ did, read: true, write: true }])
  noteWrite(requireSpace(circle))
  hint(did, requireSpace(circle))
}

export async function removeMember(
  access: Access,
  circle: ReadableCircle,
  did: DidString,
): Promise<void> {
  const manager = await manage(access, circle)
  await manager.removeMembers([did])
  noteWrite(requireSpace(circle))
  // If they were writing just then, the PDS can still list them as a writer, and
  // everyone else would keep seeing what they wrote.
  await new SpaceManager(manager.agent, manager.ref).removeWriter(did)
  noteWrite(requireSpace(circle))
  db.delete(spaceHints)
    .where(and(eq(spaceHints.did, did), eq(spaceHints.space, requireSpace(circle))))
    .run()
}

function requireSpace(circle: ReadableCircle): SpaceRefString {
  if (!isSpaceUri(circle.uri)) throw new Error('Only private circles have members')
  return circle.uri
}

async function manage(access: Access, circle: ReadableCircle): Promise<MemberspacePolicyManager> {
  return SpaceManager.open(await access.agent(), requireSpace(circle), {
    policies: [MemberspacePolicyManager],
  })
}

function remove(collection: RecordWrite['collection'], uri: string): RecordWrite {
  return { action: 'delete', collection, rkey: keyOf(uri) }
}

function keyOf(uri: string): string {
  return uri.slice(uri.lastIndexOf('/') + 1)
}
