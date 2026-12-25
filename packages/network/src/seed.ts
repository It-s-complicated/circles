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

import * as de from './lexicons/de.ts'
import * as garden from './lexicons/garden.ts'
import type { Network } from './network.ts'
import type { PersonName, SeedCircle, SeedPost } from './world.ts'
import {
  circles,
  circlesElsewhere,
  devPassword,
  handleOf,
  people,
  peopleElsewhere,
  visitor,
} from './world.ts'

const { group, override, post, recommend, subscription, thread } = garden.msg
const collections = [group, override, post, recommend, subscription, thread]
const circleSpace = de.einzelmensch.circles.circle.main

/** The lexicon wants a URL for every group. This network has several apps, so it names none of them. */
const GROUP_URL = 'https://circles.test'

/**
 * Signs in as the seeded people and writes their circles through the PDS, as an
 * app would. A circle that is already there is left alone, with everything
 * people changed in it, so running it again is safe.
 */
export async function seed({ pdsUrl, second }: Pick<Network, 'pdsUrl' | 'second'>): Promise<void> {
  const accounts = await signInAll(pdsUrl, people)
  await Promise.all(circles.map((circle) => seedCircle(circle, accounts)))
  if (!second) return
  const all = new Map([...accounts, ...(await signInAll(second.pdsUrl, peopleElsewhere))])
  await Promise.all(circlesElsewhere.map((circle) => seedCircle(circle, all)))
}

type Accounts = Map<PersonName, Client>

async function signInAll(pdsUrl: string, list: readonly { name: PersonName }[]): Promise<Accounts> {
  return new Map(
    await Promise.all(list.map(async ({ name }) => [name, await signIn(pdsUrl, name)] as const)),
  )
}

async function signIn(pdsUrl: string, name: PersonName): Promise<Client> {
  const handle = handleOf(name)
  const options = { service: pdsUrl }
  const response = await fetch(`${pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=${handle}`)
  return new Client(
    response.ok
      ? await PasswordSession.login({ ...options, identifier: handle, password: devPassword })
      : await PasswordSession.createAccount(
          { handle, email: `${name}@circles.test`, password: devPassword },
          options,
        ),
  )
}

type Entry = { collection: NsidString; rkey: string; value: LexMap }

/** One account's records in one circle: in its public repo, or in its part of the circle's space. */
type Repo = {
  uri(collection: NsidString, rkey: string): AtUriString
  /** The `collection/rkey` of everything in it. */
  keys(): Promise<Set<string>>
  create(entries: Entry[]): Promise<unknown>
}

async function seedCircle(circle: SeedCircle, accounts: Accounts): Promise<void> {
  const { owner, members } = circle
  const account = (name: PersonName) => accounts.get(name)!
  const nextKey = keySequence(circle.name)
  const random = randomFrom(circle.name)
  const skey = nextKey(circle.createdAt)
  // Anyone can post and vote in a public circle, following it or not.
  const everyone: PersonName[] = members ? [owner, ...members] : [...accounts.keys()]
  const repos = new Map(
    everyone.map((name) => [
      name,
      members
        ? spaceRepo(account(name), { authority: account(owner).assertDid, skey })
        : publicRepo(account(name)),
    ]),
  )

  const entries = new Map(everyone.map((name) => [name, [] as Entry[]]))
  const put = (
    author: PersonName,
    collection: NsidString,
    at: DatetimeString,
    value: LexMap,
  ): AtUriString => {
    const rkey = nextKey(at)
    entries.get(author)!.push({ collection, rkey, value })
    return repos.get(author)!.uri(collection, rkey)
  }

  // The group is what makes a circle show up, and it's written last. So when
  // it's there, everything else was too, and what's missing now was removed by
  // someone. Without it nobody has seen the circle, and it can be completed.
  const groupKey = nextKey(circle.createdAt)
  const groupEntry: Entry = {
    collection: group.$type,
    rkey: groupKey,
    value: group.$build({
      url: GROUP_URL,
      name: circle.name,
      description: circle.description,
    }),
  }
  const ownerRepo = repos.get(owner)!
  if ((await ownerRepo.keys()).has(`${group.$type}/${groupKey}`)) return
  const groupUri = ownerRepo.uri(group.$type, groupKey)

  for (const [index, name] of [owner, ...circle.followers].entries()) {
    const createdAt = minutesAfter(circle.createdAt, index * 47)
    put(name, subscription.$type, createdAt, subscription.$build({ group: groupUri, createdAt }))
  }

  const vote = (subject: AtUriString, author: PersonName, at: DatetimeString, appeal = 0.5) => {
    for (const [index, name] of everyone.entries()) {
      if (name === author || name === visitor) continue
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
    const actor = account(owner).assertDid
    put(owner, override.$type, createdAt, override.$build({ subject, action, createdAt, actor }))
  }

  for (const entry of circle.threads) {
    const threadUri = put(
      entry.author,
      thread.$type,
      entry.at,
      thread.$build({ group: groupUri, title: entry.title, publishedAt: entry.at }),
    )
    // No `replyTo`: that is what makes it the opening post.
    put(
      entry.author,
      post.$type,
      entry.at,
      post.$build({ thread: threadUri, textContent: entry.text, createdAt: entry.at }),
    )
    vote(threadUri, entry.author, entry.at, entry.appeal)
    if (entry.pinned) moderate(threadUri, 'pin', entry.at)

    let clock = entry.at
    const reply = (replies: SeedPost[] = [], replyTo?: AtUriString) => {
      for (const item of replies) {
        clock = minutesAfter(clock, 11 + Math.floor(random() * 60))
        const createdAt = clock
        const uri = put(
          item.author,
          post.$type,
          createdAt,
          post.$build({
            thread: threadUri,
            // Absent on a top-level comment, as the lexicon asks.
            ...(replyTo && { replyTo }),
            textContent: item.text,
            createdAt,
          }),
        )
        vote(uri, item.author, createdAt, item.appeal)
        if (item.hidden) moderate(uri, 'hide', createdAt)
        reply(item.replies, uri)
      }
    }
    reply(entry.replies)
    if (entry.locked) moderate(threadUri, 'lock', clock)
  }

  if (members) await openSpace(account(owner), skey, members.map(account))
  await Promise.all(everyone.map((name) => createMissing(repos.get(name)!, entries.get(name)!)))
  await ownerRepo.create([groupEntry])
}

/** Creates the circle's space, unless an interrupted run already did, and lets its members in. */
async function openSpace(owner: Client, skey: string, members: Client[]): Promise<void> {
  try {
    // Spelled out, because this is what makes the circle private.
    const policy = memberspace.policy.$build({
      publicRead: false,
      publicWrite: false,
      publishMembers: true,
    })
    await SpaceClient.createSpace(owner.agent, circleSpace, { skey, policy }, { safeFetch: fetch })
  } catch (error) {
    if (!isCode(error, 'SpaceAlreadyExists')) throw error
  }
  const { uri } = SpaceClient.openSpace(
    circleSpace,
    { authority: owner.assertDid, skey },
    { agent: owner.agent, safeFetch: fetch },
  )
  const manager = await SpaceManager.open(owner.agent, uri, {
    policies: [MemberspacePolicyManager],
  })
  await manager.putMembers(
    members.map(({ assertDid }) => ({ did: assertDid, read: true, write: true })),
  )
}

async function createMissing(repo: Repo, entries: Entry[]): Promise<void> {
  if (entries.length === 0) return
  const existing = await repo.keys()
  const missing = entries.filter(({ collection, rkey }) => !existing.has(`${collection}/${rkey}`))
  if (missing.length > 0) await repo.create(missing)
}

function publicRepo(client: Client): Repo {
  return {
    uri: (collection, rkey) => `at://${client.assertDid}/${collection}/${rkey}`,
    async keys() {
      const found = new Set<string>()
      for (const { $type } of collections) {
        let cursor: string | undefined
        do {
          const { body } = await client.listRecords($type, {
            limit: 100,
            ...(cursor && { cursor }),
          })
          for (const { uri } of body.records) found.add(uri.split('/').slice(-2).join('/'))
          cursor = body.cursor
        } while (cursor)
      }
      return found
    },
    create: (entries) =>
      client.applyWrites(() =>
        entries.map((entry) => ({ $type: 'com.atproto.repo.applyWrites#create', ...entry })),
      ),
  }
}

function spaceRepo(
  client: Client,
  address: { authority: Client['assertDid']; skey: string },
): Repo {
  const space = SpaceClient.openSpace(circleSpace, address, {
    agent: client.agent,
    safeFetch: fetch,
  })
  return {
    uri: (collection, rkey) => `${space.uri}/${client.assertDid}/${collection}/${rkey}`,
    async keys() {
      const found = new Set<string>()
      try {
        for await (const { collection, rkey } of space.records()) found.add(`${collection}/${rkey}`)
      } catch (error) {
        // The space, or this person's part of it, isn't there yet.
        if (!isCode(error, 'SpaceNotFound') && !isCode(error, 'RepoNotFound')) throw error
      }
      return found
    },
    create: (entries) =>
      space.applyWrites(() =>
        entries.map((entry) => ({ $type: 'com.atproto.space.applyWrites#create', ...entry })),
      ),
  }
}

const isCode = (error: unknown, code: string) =>
  error instanceof XrpcResponseError && error.error === code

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
