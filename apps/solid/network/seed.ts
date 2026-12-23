import { TID } from '@atproto/common-web'
import type { AtUriString, DatetimeString, LexMap, NsidString } from '@atproto/lex'
import { Client, toDatetimeString, XrpcResponseError } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import {
  MemberspacePolicyManager,
  memberspace,
  SpaceClient,
  SpaceManager,
} from '@atproto/lex-space'

import type { CircleRepo, RecordWrite } from '../src/atproto/circle-repo.ts'
import { publicRepo, spaceRepo } from '../src/atproto/circle-repo.ts'
import * as de from '../src/lexicons/de.ts'
import * as garden from '../src/lexicons/garden.ts'
import type { SeedCircle, SeedPost, SeedUser } from './seed-data.ts'
import { SEED_CIRCLES, SEED_PASSWORD, SEED_USERS, VISITOR } from './seed-data.ts'

const { group, override, post, recommend, subscription, thread } = garden.msg
const circleSpace = de.einzelmensch.circles.circle.main

type SeedOptions = {
  pdsUrl: string
  /** The app's public origin, for the `url` each group record has to carry. */
  appOrigin: `${string}://${string}`
  /** An earlier run finished, and people have used the network since. */
  wasSeeded: boolean
}

/**
 * Signs in as the seeded people and writes their circles through the PDS, as
 * the app would. Running it again adds what is missing, under the same keys, and
 * changes nothing that is there.
 */
export async function seed({ pdsUrl, appOrigin, wasSeeded }: SeedOptions): Promise<void> {
  const accounts = new Map(
    await Promise.all(
      SEED_USERS.map(async (name) => [name, new Client(await signIn(pdsUrl, name))] as const),
    ),
  )
  const account = (name: SeedUser) => accounts.get(name)!

  await Promise.all(SEED_CIRCLES.map((circle) => seedCircle(circle, account, appOrigin, wasSeeded)))
}

async function signIn(pdsUrl: string, name: SeedUser): Promise<PasswordSession> {
  const handle = `${name}.test` as const
  const response = await fetch(`${pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=${handle}`)
  if (response.ok) {
    return PasswordSession.login({ service: pdsUrl, identifier: handle, password: SEED_PASSWORD })
  }
  return PasswordSession.createAccount(
    { handle, email: `${name}@circles.test`, password: SEED_PASSWORD },
    { service: pdsUrl },
  )
}

async function seedCircle(
  circle: SeedCircle,
  account: (name: SeedUser) => Client,
  appOrigin: SeedOptions['appOrigin'],
  wasSeeded: boolean,
): Promise<void> {
  const joined = [circle.owner, ...circle.members]
  // Anyone can post and vote in a public circle, joined or not.
  const everyone = circle.private ? joined : SEED_USERS
  const nextKey = keySequence(circle.name)
  const repos = circle.private
    ? await openSpace(circle, account, nextKey(circle.createdAt), wasSeeded)
    : new Map(everyone.map((name) => [name, publicSeedRepo(account(name))]))

  const writes = new Map<SeedUser, RecordWrite[]>(everyone.map((name) => [name, []]))
  const put = (
    author: SeedUser,
    collection: NsidString,
    at: DatetimeString,
    value: LexMap,
  ): AtUriString => {
    const rkey = nextKey(at)
    writes.get(author)!.push({ action: 'create', collection, rkey, value })
    return repos.get(author)!.uri(collection, rkey)
  }
  const random = randomFrom(circle.name)

  const groupUri = put(
    circle.owner,
    group.$type,
    circle.createdAt,
    group.$build({ url: appOrigin, name: circle.name, description: circle.description }),
  )
  for (const [index, name] of joined.entries()) {
    const createdAt = minutesAfter(circle.createdAt, index * 47)
    put(name, subscription.$type, createdAt, subscription.$build({ group: groupUri, createdAt }))
  }

  const vote = (subject: AtUriString, author: SeedUser, at: DatetimeString, appeal = 0.5) => {
    for (const [index, name] of everyone.entries()) {
      if (name === author || name === VISITOR) continue
      const roll = random()
      if (roll > 0.85 && appeal > 0.2) continue
      const direction = roll < appeal ? 'up' : roll > 0.7 ? 'down' : undefined
      if (!direction) continue
      const createdAt = minutesAfter(at, 9 + index * 13)
      put(name, recommend.$type, createdAt, recommend.$build({ subject, direction, createdAt }))
    }
  }
  const moderate = (subject: AtUriString, action: 'hide' | 'lock' | 'pin', at: DatetimeString) => {
    const createdAt = minutesAfter(at, 5)
    put(
      circle.owner,
      override.$type,
      createdAt,
      override.$build({ subject, action, createdAt, actor: account(circle.owner).assertDid }),
    )
  }

  for (const entry of circle.threads) {
    const threadUri = put(
      entry.author,
      thread.$type,
      entry.at,
      thread.$build({ group: groupUri, title: entry.title, publishedAt: entry.at }),
    )
    const openingUri = put(
      entry.author,
      post.$type,
      entry.at,
      post.$build({ thread: threadUri, textContent: entry.text, createdAt: entry.at }),
    )
    vote(threadUri, entry.author, entry.at, entry.appeal)
    if (entry.pinned) moderate(threadUri, 'pin', entry.at)

    let clock = entry.at
    const reply = (parentUri: AtUriString, replies: SeedPost[] = []) => {
      for (const item of replies) {
        clock = minutesAfter(clock, 11 + Math.floor(random() * 60))
        const createdAt = clock
        const uri = put(
          item.author,
          post.$type,
          createdAt,
          post.$build({
            thread: threadUri,
            replyTo: parentUri,
            textContent: item.text,
            createdAt,
          }),
        )
        vote(uri, item.author, createdAt, item.appeal)
        if (item.hidden) moderate(uri, 'hide', createdAt)
        reply(uri, item.replies)
      }
    }
    reply(openingUri, entry.replies)
    if (entry.locked) moderate(threadUri, 'lock', clock)
  }

  // The owner first: the group has to exist before anyone points at it.
  for (const name of [circle.owner, ...everyone.filter((other) => other !== circle.owner)]) {
    if (writes.get(name)!.length > 0) await writeAll(repos.get(name)!, writes.get(name)!)
  }
}

/** Opens the circle's space for everyone in it. */
async function openSpace(
  circle: SeedCircle,
  account: (name: SeedUser) => Client,
  skey: string,
  wasSeeded: boolean,
): Promise<Map<SeedUser, SeedRepo>> {
  const { agent, assertDid: authority } = account(circle.owner)
  const open = (name: SeedUser) =>
    SpaceClient.openSpace(
      circleSpace,
      { authority, skey },
      { agent: account(name).agent, safeFetch: fetch },
    )
  const space = open(circle.owner)
  let isNew = true
  try {
    const policy = memberspace.policy.$build({})
    await SpaceClient.createSpace(agent, circleSpace, { skey, policy }, { safeFetch: fetch })
  } catch (error) {
    if (!(error instanceof XrpcResponseError) || error.error !== 'SpaceAlreadyExists') throw error
    isNew = false
  }
  // After the first complete run, who is in an existing circle is up to its owner.
  if (isNew || !wasSeeded) {
    const manager = await SpaceManager.open(agent, space.uri, {
      policies: [MemberspacePolicyManager],
    })
    await manager.putMembers(
      circle.members.map((name) => ({ did: account(name).assertDid, read: true, write: true })),
    )
  }

  return new Map([circle.owner, ...circle.members].map((name) => [name, spaceSeedRepo(open(name))]))
}

/** A repo that can also list the `collection/rkey` of everything in it. */
type SeedRepo = CircleRepo & { keys(): Promise<Set<string>> }

function spaceSeedRepo(space: SpaceClient): SeedRepo {
  const keys = async () => {
    const found = new Set<string>()
    for await (const { collection, rkey } of space.records()) found.add(`${collection}/${rkey}`)
    return found
  }
  return { ...spaceRepo(space), keys }
}

function publicSeedRepo(client: Client): SeedRepo {
  const keys = async () => {
    const found = new Set<string>()
    for (const { $type } of [group, thread, post, recommend, subscription, override]) {
      let cursor: string | undefined
      do {
        const { body } = await client.listRecords($type, { limit: 100, cursor })
        for (const { uri } of body.records) found.add(uri.split('/').slice(-2).join('/'))
        cursor = body.cursor
      } while (cursor)
    }
    return found
  }
  return { ...publicRepo(client), keys }
}

/** Writes the records that aren't there yet. */
async function writeAll(repo: SeedRepo, writes: RecordWrite[]): Promise<void> {
  const existing = await repo.keys()
  const missing = writes.filter(({ collection, rkey }) => !existing.has(`${collection}/${rkey}`))
  if (missing.length > 0) await repo.write(missing)
}

/** Record keys that sort by time and come out the same on every run. */
function keySequence(circleName: string): (at: string) => string {
  const random = randomFrom(circleName)
  let count = 0
  return (at) => {
    count += 1
    return TID.fromTime(Date.parse(at) * 1000 + count, Math.floor(random() * 1024)).toString()
  }
}

/** A small seeded generator (mulberry32), so votes and gaps never change between runs. */
function randomFrom(text: string): () => number {
  let state = 2_166_136_261
  for (const char of text) state = Math.imul(state ^ char.charCodeAt(0), 16_777_619)
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

function minutesAfter(at: DatetimeString, minutes: number): DatetimeString {
  return toDatetimeString(new Date(Date.parse(at) + minutes * 60_000))
}
