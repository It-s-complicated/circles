import { mkdtemp, rm } from 'node:fs/promises'
import type { Server } from 'node:http'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import type { DidString } from '@atproto/lex'
import { Client } from '@atproto/lex'
import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import type { Network } from '@circles/network/network'
import { startNetwork } from '@circles/network/network'
import { seed } from '@circles/network/seed'
import type { PersonName } from '@circles/network/world'
import { circles } from '@circles/network/world'
import { createRequestEvent } from '@solidjs/web'
import { provideRequestEvent } from '@solidjs/web/storage'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { addressKey } from '../data/address.ts'
import type { CircleAddress, ThreadAddress } from '../data/address.ts'

// Runs the server functions against a real PDS, as different people. The ports
// and origins are in .env.test.

const CIRCLE = 'Maple Street Supper Club'
const seeded = circles.find(({ name }) => name === CIRCLE)!
const secrets = [CIRCLE, seeded.description, ...seeded.threads.map(({ title }) => title)]

let dataDir: string
let network: Network
/** Where the PDS tells the app that a circle changed. */
let updates: Server
// These read from the PDS as soon as they are imported, so it has to run first.
let data: typeof import('../data/api.ts')
let access: typeof import('./access.ts')
let dev: typeof import('./auth/dev.ts')
let circle: CircleAddress & { owner: DidString }
let thread: ThreadAddress

const dids = new Map<PersonName, DidString>()

/** Runs a request as someone, or signed out. */
async function as<T>(user: PersonName | null, run: () => Promise<T>): Promise<T> {
  const did = user && dids.get(user)!
  const viewer = new access.Access(did && { did, kind: 'dev' })
  const request = new Request('http://127.0.0.1:3120/')
  return provideRequestEvent(createRequestEvent(request, { locals: { access: viewer } }), run)
}

/** The private thread as it is now. */
const load = async (user: PersonName) => (await as(user, () => data.loadThread(thread, 'top')))!

/** Everything a page can load, as text. */
async function everythingFor(user: PersonName | null): Promise<string> {
  const loads: (() => Promise<unknown>)[] = [
    () => data.loadViewer(),
    () => data.loadCircles(),
    () => data.loadFeed('followed', 'new', 1),
    () => data.loadFeed('public', 'new', 1),
    () => data.loadFeed('public', 'top', 1),
    () => data.loadFeed('public', 'new', 2),
    () => data.loadCircle(circle),
    () => data.loadCirclePage(circle, 'new', 1),
    () => data.loadThread(thread, 'new'),
    () => data.loadMembers(circle),
  ]
  const results = await Promise.all(loads.map((read) => as(user, read)))
  return JSON.stringify(results)
}

/** What the form gets back when a request is refused, or the response if it ended with one. */
async function answer(user: PersonName | null, run: () => Promise<unknown>): Promise<unknown> {
  try {
    await as(user, run)
  } catch (error) {
    if (error instanceof Error) throw error
    return error
  }
  return 'allowed'
}

const REFUSED = { form: 'This is no longer available' }
const SIGNED_OUT = { form: 'Sign in first' }

/** Decides about a comment in the thread, or about the thread itself. */
const moderate = (user: PersonName | null, comment: string | null, action: string) =>
  answer(user, () => data.submitModeration(thread, comment, action))

function form(fields: Record<string, string>): FormData {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return body
}

/** Changes the member list on the PDS, as another app would. */
async function inAnotherApp(change: 'add' | 'remove', user: PersonName): Promise<void> {
  const space = new SpaceRef(circle.owner, 'de.einzelmensch.circles.circle', circle.key.slice(1))
  const manager = await SpaceManager.open(await dev.devAgent(circle.owner), space, {
    policies: [MemberspacePolicyManager],
  })
  const did = dids.get(user)!
  if (change === 'add') await manager.putMembers([{ did, read: true, write: true }])
  else await manager.removeMembers([did])
}

/** How often space hosts were asked for access meanwhile. */
async function questions(run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(globalThis, 'fetch')
  await run()
  const asked = spy.mock.calls.filter(([input]) => {
    const url = input instanceof Request ? input.url : String(input)
    return url.includes('authorizeSpaceSync')
  })
  spy.mockRestore()
  return asked.length
}

const post = (body: unknown) =>
  new Request('http://app', { method: 'POST', body: JSON.stringify(body) })

const isOpenTo = async (user: PersonName) =>
  (await as(user, () => data.loadCircle(circle))) !== null

async function listenForUpdates(): Promise<void> {
  const { confirmRegistration, receiveUpdate } = await import('./index/updates.ts')
  const methods = { confirmRegistration, notifySpaceUpdate: receiveUpdate }
  updates = createServer(async (incoming, outgoing) => {
    const method = Object.entries(methods).find(([name]) => incoming.url!.endsWith(`.${name}`))!
    const response = await method[1](post(await json(incoming)))
    outgoing.writeHead(response.status, { 'content-type': 'application/json' })
    outgoing.end(await response.text())
  })
  await new Promise<void>((resolve) => {
    updates.listen(3120, resolve)
  })
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-access-'))
  network = await startNetwork({ dataDir, plcPort: 3122, pdsPort: 3121 })
  await seed(network)
  data = await import('../data/api.ts')
  access = await import('./access.ts')
  dev = await import('./auth/dev.ts')
  await listenForUpdates()
  const { publicIndexReady } = await import('./index/public.ts')
  const { discoverSpaces } = await import('./discover.ts')
  await publicIndexReady
  // What signing in does.
  await Promise.all(
    (['odessa', 'juno', 'milo', 'petra'] as const).map(async (user) => {
      const did = await dev.signInAsSeedUser(user)
      dids.set(user, did)
      await discoverSpaces(await dev.devAgent(did))
    }),
  )
  const found = await as('odessa', () => data.loadCircles())
  const summary = found.find((detail) => detail.circle.name === CIRCLE)!.circle
  circle = { owner: summary.owner.did, key: addressKey(summary) }
  const page = await as('odessa', () => data.loadCirclePage(circle, 'top', 1))
  const first = page!.threads.threads[0]!
  thread = { ...circle, author: first.author.did, thread: first.key }
}, 60_000)

afterAll(async () => {
  const { stopPublicIndex } = await import('./index/public.ts')
  await stopPublicIndex()
  updates.closeAllConnections()
  updates.close()
  await network.close()
  await rm(dataDir, { recursive: true })
})

describe('a private circle', () => {
  it.each(['odessa', 'juno', 'milo'] as const)('is open to %s, who is in it', async (user) => {
    const seen = await everythingFor(user)
    for (const secret of secrets) expect(seen).toContain(JSON.stringify(secret).slice(1, -1))
  })

  it.each(['petra', null] as const)('does not exist for %s', async (user) => {
    const seen = await everythingFor(user)
    for (const secret of secrets) expect(seen).not.toContain(secret)
    expect(seen).not.toContain('at:space')
    expect(seen).not.toContain(circle.key.slice(1))
    expect(await as(user, () => data.loadCircle(circle))).toBeNull()
    expect(await as(user, () => data.loadCirclePage(circle, 'new', 1))).toBeNull()
    expect(await as(user, () => data.loadThread(thread, 'new'))).toBeNull()
  })

  it('answers the same for a forbidden and an unknown address', async () => {
    const unknown = { ...circle, key: '!3zzzzzzzzzzz2' }
    expect(await answer('petra', () => data.submitFollow(unknown, true))).toEqual(REFUSED)
    expect(await as('petra', () => data.loadCircle(unknown))).toBeNull()
  })

  it.each(['petra', null] as const)('takes nothing from %s', async (user) => {
    const attempts = [
      () => data.submitFollow(circle, true),
      () => data.submitModeration(thread, null, 'hide'),
      () => data.submitThread(circle, form({ title: 'Hello', text: 'Let me in' })),
      () => data.submitComment(thread, null, form({ text: 'Let me in' })),
      () => data.submitVote(thread, null, 1),
      () => data.submitMember(circle, form({ handle: 'petra.test' })),
      () => data.submitMemberRemoval(circle, dids.get('juno')!),
    ]
    const before = await everythingFor('odessa')
    for (const attempt of attempts) {
      expect(await answer(user, attempt)).toEqual(user ? REFUSED : SIGNED_OUT)
    }
    expect(await everythingFor('odessa')).toEqual(before)
  })

  it('shows its member list to the owner only', async () => {
    const members = await as('odessa', () => data.loadMembers(circle))
    expect(members!.map(({ handle }) => handle)).toContain('juno.test')
    expect(await as('juno', () => data.loadMembers(circle))).toBeNull()
    expect(
      await answer('juno', () => data.submitMember(circle, form({ handle: 'petra.test' }))),
    ).toEqual(REFUSED)
    expect(await answer('juno', () => data.submitMemberRemoval(circle, dids.get('milo')!))).toEqual(
      REFUSED,
    )
  })

  it('stays out of public repos when people use it', async () => {
    const title = 'A thread nobody else may hear about'
    expect(
      await answer('juno', () => data.submitThread(circle, form({ title, text: 'Shh' }))),
    ).toMatchObject({ status: 302 })
    const page = await as('odessa', () => data.loadCirclePage(circle, 'new', 1))
    const written = page!.threads.threads.find((found) => found.title === title)!
    const address = { ...circle, author: written.author.did, thread: written.key }
    await as('odessa', () => data.submitVote(address, null, 1))
    await as('milo', () => data.submitComment(address, null, form({ text: 'Our secret' })))

    const detail = await as('juno', () => data.loadThread(address, 'new'))
    expect(detail!.thread).toMatchObject({ score: 1, commentCount: 1 })
    const [comment] = detail!.comments
    expect(comment!.content!.text).toBe('Our secret')

    await as('odessa', () => data.submitVote(address, comment!.uri, 1))
    await as('milo', () => data.submitVote(address, comment!.uri, -1))
    await as('milo', () => data.submitVote(address, comment!.uri, 1))
    const voted = await as('milo', () => data.loadThread(address, 'new'))
    expect(voted!.comments[0]!.content).toMatchObject({ score: 2, vote: 1 })

    // Creating a circle, unfollowing one and following it again.
    const name = 'A circle nobody else may hear about'
    const created = form({ name, description: '', visibility: 'private' })
    expect(await answer('milo', () => data.submitCircle(created))).toMatchObject({ status: 302 })
    const mine = await as('milo', () => data.loadCircles())
    const own = mine.find((found) => found.circle.name === name)!.circle
    await as('milo', () => data.submitFollow(circle, false))
    await as('milo', () => data.submitFollow(circle, true))
    expect(await as('milo', () => data.loadCircle(circle))).toMatchObject({ isFollowing: true })

    for (const user of ['odessa', 'juno', 'milo'] as const) {
      const repo = await publicRepo(dids.get(user)!)
      // Proves that this is the repo, and that it can be searched as text.
      expect(repo).toContain('garden.msg.')
      for (const secret of ['at:space', title, name, 'Our secret', circle.key.slice(1), own.key]) {
        expect(repo).not.toContain(secret)
      }
    }
  })

  it('stays open to a member who unfollows it', async () => {
    const feed = async (scope: 'followed' | 'public') => {
      const { threads } = await as('milo', () => data.loadFeed(scope, 'new', 1))
      return threads.map(({ circle: { name } }) => name)
    }
    expect(await feed('followed')).toContain(CIRCLE)
    expect(await feed('public')).not.toContain(CIRCLE)

    await as('milo', () => data.submitFollow(circle, false))
    expect(await feed('followed')).not.toContain(CIRCLE)
    const directory = await as('milo', () => data.loadCircles())
    expect(directory.find(({ circle: { name } }) => name === CIRCLE)).toMatchObject({
      isFollowing: false,
    })
    expect(await as('milo', () => data.loadThread(thread, 'new'))).not.toBeNull()

    await as('milo', () => data.submitFollow(circle, true))
    expect(await feed('followed')).toContain(CIRCLE)
  })

  it('shows what its owner hid to nobody else', async () => {
    const [comment] = (await load('milo')).comments
    const text = comment!.content!.text
    const find = async (user: PersonName) =>
      (await load(user)).comments.find(
        ({ status, uri }) => uri === comment!.uri || status === 'hidden',
      )
    expect(await moderate('milo', comment!.uri, 'hide')).toEqual(REFUSED)
    expect(await find('milo')).toMatchObject({ content: { text } })

    await moderate('odessa', comment!.uri, 'hide')
    expect(await find('milo')).toMatchObject({ status: 'hidden', content: null })
    const forMilo = await everythingFor('milo')
    expect(forMilo).not.toContain(text)
    // The URI says who wrote it.
    expect(forMilo).not.toContain(comment!.uri)
    expect(await find('odessa')).toMatchObject({ status: 'hidden', content: { text } })
    // Nobody can add to what is hidden.
    for (const user of ['odessa', 'milo'] as const) {
      const reply = form({ text: 'Hello' })
      expect(await answer(user, () => data.submitComment(thread, comment!.uri, reply))).toEqual(
        REFUSED,
      )
      expect(await answer(user, () => data.submitVote(thread, comment!.uri, 1))).toEqual(REFUSED)
    }
    await moderate('odessa', comment!.uri, 'unhide')
    expect(await find('milo')).toMatchObject({ content: { text } })

    const { title } = (await load('milo')).thread
    await moderate('odessa', null, 'hide')
    expect(await everythingFor('milo')).not.toContain(title)
    expect(await load('milo')).toMatchObject({
      thread: { hidden: true, title: '', excerpt: '' },
      opening: null,
      comments: [],
    })
    const forOwner = await as('odessa', () => data.loadCirclePage(circle, 'new', 1))
    expect(forOwner!.threads.threads.map((found) => found.title)).toContain(title)
    await moderate('odessa', null, 'unhide')
    expect(await everythingFor('milo')).toContain(title)
    expect(await publicRepo(dids.get('odessa')!)).not.toContain('at:space')
  })

  it('counts its owner’s last decision, and only the kinds it knows', async () => {
    const { indexRecord } = await import('./index/records.ts')
    const { opening, thread: found } = await load('odessa')
    const text = opening!.text!
    const space = SpaceRef.for(found.uri)
    const write = (rkey: string, action: string, createdAt: string, until?: string) => {
      const uri = space.recordUri(dids.get('odessa')!, 'garden.msg.override', rkey).toString()
      const subject = opening!.uri
      indexRecord(uri, {
        $type: 'garden.msg.override',
        subject,
        action,
        createdAt,
        ...(until && { until }),
      })
    }
    write('one', 'hide', '2026-12-01T10:00:00.000Z')
    write('two', 'unhide', '2026-12-01T09:00:00.000Z')
    write('three', 'ununhide', '2026-12-01T11:00:00.000Z')
    expect((await load('milo')).opening).toMatchObject({ text: null, hidden: true })
    expect(await everythingFor('milo')).not.toContain(text)
    // The opening post can be hidden by itself, in another app. The owner gets it back here.
    expect((await load('odessa')).opening).toMatchObject({ text, hidden: true })
    // A newer decision that has lapsed ends the earlier one too.
    write('four', 'hide', '2026-12-01T12:00:00.000Z', '2026-12-01T13:00:00.000Z')
    expect((await load('milo')).opening).toMatchObject({ text, hidden: false })
    write('five', 'hide', '2026-12-01T14:00:00.000Z')
    expect((await load('milo')).opening).toMatchObject({ text: null, hidden: true })
    await moderate('odessa', opening!.uri, 'unhide')
    expect((await load('milo')).opening).toMatchObject({ text, hidden: false })
  })

  it('has threads that its owner can lock and pin', async () => {
    const decide = (action: string) => moderate('odessa', null, action)
    const comment = (user: PersonName) =>
      answer(user, () => data.submitComment(thread, null, form({ text: `From ${user}` })))
    await decide('lock')
    expect(await comment('milo')).toEqual({ form: 'This thread is locked' })
    expect(await comment('odessa')).toBe('allowed')
    const { comments } = (await as('milo', () => data.loadThread(thread, 'new')))!
    expect(comments[0]!.content!.text).toBe('From odessa')
    expect(await moderate('odessa', comments[0]!.uri, 'pin')).toEqual(REFUSED)
    await decide('unlock')
    expect(await comment('milo')).toBe('allowed')

    const first = async () => {
      const page = await as('milo', () => data.loadCirclePage(circle, 'new', 1))
      return page!.threads.threads[0]!
    }
    const before = await first()
    expect(before.key).not.toBe(thread.thread)
    await decide('pin')
    expect(await first()).toMatchObject({ key: thread.thread, pinned: true })
    await decide('unpin')
    expect((await first()).key).toBe(before.key)
  })

  it('is never mistaken for a public circle with the same key', async () => {
    const agent = await dev.devAgent(circle.owner)
    const { publicRepo: repoOf } = await import('../atproto/circle-repo.ts')
    const { commitIndexed } = await import('./index/public.ts')
    const garden = await import('../lexicons/garden.ts')
    const key = circle.key.slice(1)
    const { group } = garden.msg
    const place = { collection: group.$type, rkey: key } as const
    const value = group.$build({ url: 'http://127.0.0.1:3120', name: 'Public twin' })
    const repo = repoOf(new Client(agent))
    const { rev } = await repo.write([{ action: 'create', ...place, value }])
    await commitIndexed(circle.owner, rev!)

    const twin = await as(null, () => data.loadCircle({ ...circle, key }))
    expect(twin!.circle).toMatchObject({ name: 'Public twin', private: false })
    expect(await as(null, () => data.loadCircle(circle))).toBeNull()
    expect(await as('juno', () => data.loadCircle(circle))).toMatchObject({
      circle: { name: CIRCLE, private: true },
    })
    const text = 'Only for the supper club'
    await answer('juno', () => data.submitThread(circle, form({ title: 'Twin check', text })))
    expect(await everythingFor('odessa')).toContain(text)
    expect(await publicRepo(dids.get('juno')!)).not.toContain(text)
    await repo.write([{ action: 'delete', ...place }])
  })

  it('refuses targets from another circle', async () => {
    const elsewhere = await as('odessa', () => data.loadFeed('public', 'top', 1))
    const other = elsewhere.threads.find(({ commentCount }) => commentCount > 0)!
    const mixed = { ...circle, author: other.author.did, thread: other.key }
    expect(await as('odessa', () => data.loadThread(mixed, 'new'))).toBeNull()
    expect(
      await answer('odessa', () => data.submitComment(mixed, null, form({ text: 'Wrong room' }))),
    ).toEqual(REFUSED)
    expect(await answer('odessa', () => data.submitVote(thread, other.uri, 1))).toEqual(REFUSED)

    const publicAddress = {
      owner: other.circle.owner.did,
      key: addressKey(other.circle),
      author: other.author.did,
      thread: other.key,
    }
    const inside = await as('odessa', () => data.loadThread(thread, 'new'))
    const secretComment = inside!.comments[0]!.uri
    expect(await answer('odessa', () => data.submitVote(publicAddress, secretComment, 1))).toEqual(
      REFUSED,
    )
    expect(
      await answer('odessa', () =>
        data.submitComment(publicAddress, secretComment, form({ text: 'Leak' })),
      ),
    ).toEqual(REFUSED)
  })

  it('closes for a removed member on their next request, and opens again when they return', async () => {
    expect(await everythingFor('milo')).toContain(CIRCLE)
    const note = 'Milo was here'
    await as('milo', () => data.submitComment(thread, null, form({ text: note })))
    expect(await everythingFor('odessa')).toContain(note)
    await as('odessa', () => data.submitMemberRemoval(circle, dids.get('milo')!))

    const seen = await everythingFor('milo')
    for (const secret of secrets) expect(seen).not.toContain(secret)
    expect(seen).not.toContain(circle.key.slice(1))
    expect(await answer('milo', () => data.submitVote(thread, null, -1))).toEqual(REFUSED)
    expect(
      await answer('milo', () => data.submitComment(thread, null, form({ text: 'Still here' }))),
    ).toEqual(REFUSED)
    // What he wrote left with him.
    expect(await everythingFor('odessa')).not.toContain(note)

    await as('odessa', () => data.submitMember(circle, form({ handle: '@milo.test' })))
    expect(await as('milo', () => data.loadCircle(circle))).not.toBeNull()
  })

  it('never shows what was written after someone left, even in a request already running', async () => {
    const viewer = new access.Access({ did: dids.get('petra')!, kind: 'dev' })
    await as('odessa', () => data.submitMember(circle, form({ handle: 'petra.test' })))
    const text = 'Petra has left, finally'
    const answers: string[] = []
    const result = await viewer.read(async () => {
      const found = await viewer.circle(circle.owner, circle.key)
      answers.push(found ? 'open' : 'closed')
      if (answers.length === 1) {
        await as('odessa', () => data.submitMemberRemoval(circle, dids.get('petra')!))
        await as('juno', () => data.submitComment(thread, null, form({ text })))
        await everythingFor('odessa')
      }
      return found
    })
    expect(answers).toEqual(['open', 'closed'])
    expect(result).toBeNull()
  })

  it('lets a newly added person in', async () => {
    expect(await as('petra', () => data.loadCircle(circle))).toBeNull()
    await as('odessa', () => data.submitMember(circle, form({ handle: 'petra.test' })))
    const viewer = await as('petra', () => data.loadViewer())
    expect(viewer!.circles.map(({ name }) => name)).toContain(CIRCLE)
    await as('odessa', () => data.submitMemberRemoval(circle, dids.get('petra')!))
    expect(await as('petra', () => data.loadCircle(circle))).toBeNull()
  })
})

/** An account's whole public repo, the way any other server gets it. */
async function publicRepo(did: DidString): Promise<string> {
  const response = await fetch(`${network.pdsUrl}/xrpc/com.atproto.sync.getRepo?did=${did}`)
  expect(response.status).toBe(200)
  return Buffer.from(await response.arrayBuffer()).toString('latin1')
}

it('stores and shows texts as long as people may write them', async () => {
  // One character to a reader, 18 bytes in a record.
  const family = '👩‍👩‍👧'
  const [title, text, comment] = [200, 40_000, 10_000].map((length) => family.repeat(length))
  const posted = await answer('juno', () =>
    data.submitThread(circle, form({ title: title!, text: text! })),
  )
  expect(posted).toMatchObject({ status: 302 })
  const page = await as('juno', () => data.loadCirclePage(circle, 'new', 1))
  const written = page!.threads.threads.find((found) => found.title === title)!
  const address = { ...circle, author: written.author.did, thread: written.key }
  await as('juno', () => data.submitComment(address, null, form({ text: comment! })))
  const detail = await as('odessa', () => data.loadThread(address, 'new'))
  expect(detail!.opening!.text).toBe(text)
  expect(detail!.comments[0]!.content!.text).toBe(comment)
})

it('orders the comments of a thread the same way at every level', async () => {
  const world = await as('juno', () => data.loadFeed('public', 'top', 1))
  const busiest = world.threads.toSorted((a, b) => b.commentCount - a.commentCount)[0]!
  const { author, circle: place, key } = busiest
  const address = { owner: place.owner.did, key: place.key, author: author.did, thread: key }
  type Level = NonNullable<Awaited<ReturnType<typeof data.loadThread>>>['comments']
  const levels = (comments: Level): Level[] => [
    comments.filter(({ content }) => content),
    ...comments.flatMap(({ replies }) => levels(replies)),
  ]
  const time = ({ content }: Level[number]) => Date.parse(content!.createdAt)
  const score = ({ content }: Level[number]) => content!.score
  const expected = {
    old: (a: Level[number], b: Level[number]) => time(a) - time(b),
    new: (a: Level[number], b: Level[number]) => time(b) - time(a),
    top: (a: Level[number], b: Level[number]) => score(b) - score(a) || time(a) - time(b),
  }
  for (const [sort, compare] of Object.entries(expected)) {
    const detail = await as('juno', () => data.loadThread(address, sort))
    const all = levels(detail!.comments)
    expect(all.some((level) => level.length > 1)).toBe(true)
    for (const level of all) expect(level).toEqual(level.toSorted(compare))
  }
  // Whatever else an address says means the best first.
  const [nonsense, best] = await Promise.all(
    ['nonsense', 'top'].map((sort) => as('juno', () => data.loadThread(address, sort))),
  )
  expect(nonsense).toEqual(best)
})

// Last, because the PDS refuses what seems to come from the future once time is back.
describe('the copy of a member list', () => {
  const MINUTE = 60_000
  const later = (minutes: number) =>
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + minutes * MINUTE })

  beforeAll(async () => {
    // Someone who never wrote anything here.
    await inAnotherApp('add', 'petra')
  })
  afterAll(() => {
    vi.useRealTimers()
  })

  it('answers while nothing changes, for whoever is on it', async () => {
    for (const user of ['odessa', 'milo', 'petra'] as const) await everythingFor(user)
    for (const user of ['odessa', 'milo', 'petra'] as const) {
      expect(await questions(() => everythingFor(user))).toBe(0)
      expect(await everythingFor(user)).toContain(CIRCLE)
    }
  })

  it('leads someone to a circle they were added to in another app', async () => {
    await inAnotherApp('remove', 'petra')
    await vi.waitFor(async () => expect(await isOpenTo('petra')).toBe(false))
    await inAnotherApp('add', 'petra')
    await vi.waitFor(async () => {
      await everythingFor('odessa')
      const viewer = await as('petra', () => data.loadViewer())
      expect(viewer!.circles.map(({ name }) => name)).toContain(CIRCLE)
    })
  })

  it('never says no by itself, so that nobody learns that there is one', async () => {
    await inAnotherApp('remove', 'petra')
    await vi.waitFor(async () => expect(await isOpenTo('petra')).toBe(false))
    await everythingFor('odessa')
    const unknown = { ...circle, key: '!3zzzzzzzzzzz2' }
    for (const address of [circle, unknown]) {
      expect(await questions(() => as('petra', () => data.loadCircle(address)))).toBe(1)
    }
  })

  it('goes on being told about changes after someone was refused', async () => {
    await everythingFor('odessa')
    await everythingFor('milo')
    expect(await isOpenTo('petra')).toBe(false)
    await inAnotherApp('remove', 'milo')
    await vi.waitFor(async () => expect(await isOpenTo('milo')).toBe(false))
    await inAnotherApp('add', 'milo')
    await vi.waitFor(async () => expect(await isOpenTo('milo')).toBe(true))
  })

  it('takes news only from the space host, and answers strangers all the same', async () => {
    const { confirmRegistration, receiveUpdate } = await import('./index/updates.ts')
    const key = circle.key.slice(1)
    const answers = [key, '3zzzzzzzzzzz2'].flatMap((skey) => {
      const space = new SpaceRef(circle.owner, 'de.einzelmensch.circles.circle', skey).toString()
      const token = `${circle.owner} guessed`
      const update = { $type: 'com.atproto.space.notifySpaceUpdate#spaceDeleted' }
      return [
        confirmRegistration(post({ space, token, challenge: 'x' })),
        receiveUpdate(post({ space, token, update })),
        receiveUpdate(post('nonsense')),
      ]
    })
    const texts = (await Promise.all(answers)).map(async (one) => [one.status, await one.text()])
    expect(new Set((await Promise.all(texts)).map(String)).size).toBe(1)
    expect(await questions(() => everythingFor('odessa'))).toBe(0)
  })

  it('makes everyone ask again after ten minutes, whoever else is around', async () => {
    await everythingFor('odessa')
    await everythingFor('milo')
    later(8)
    expect(await questions(() => isOpenTo('milo'))).toBe(0)
    // Keeps the copy alive for the others.
    await as('odessa', () => data.submitVote(thread, null, 1))
    await as('odessa', () => data.submitVote(thread, null, 0))
    later(2)
    expect(await questions(() => isOpenTo('odessa'))).toBeGreaterThan(0)
    expect(await questions(() => isOpenTo('milo'))).toBe(1)
    expect(await questions(() => isOpenTo('milo'))).toBe(0)
  })

  it('goes on being told about changes when a refusal overlaps a visit', async () => {
    later(10)
    // Holds back what the outsider asks until a member's visit is over.
    const asked = Promise.withResolvers<void>()
    const visited = Promise.withResolvers<void>()
    const originalFetch = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url.includes('authorizeSpaceSync')) {
        spy.mockRestore()
        asked.resolve()
        await visited.promise
      }
      return originalFetch(input, init)
    })
    const outsider = isOpenTo('petra')
    await asked.promise
    expect(await isOpenTo('milo')).toBe(true)
    visited.resolve()
    expect(await outsider).toBe(false)
    expect(await questions(() => isOpenTo('milo'))).toBe(0)

    await inAnotherApp('remove', 'milo')
    await vi.waitFor(async () => expect(await isOpenTo('milo')).toBe(false))
    await inAnotherApp('add', 'milo')
    await vi.waitFor(async () => expect(await isOpenTo('milo')).toBe(true))
  })

  it('is out of date for ten minutes at most when the news gets lost', async () => {
    await everythingFor('odessa')
    await everythingFor('milo')
    updates.closeAllConnections()
    await new Promise((resolve) => {
      updates.close(resolve)
    })
    await inAnotherApp('remove', 'milo')
    later(10)
    expect(await isOpenTo('milo')).toBe(false)
    expect(await isOpenTo('odessa')).toBe(true)
    await inAnotherApp('add', 'milo')

    // The PDS doesn't accept a registration for a circle it can't confirm.
    const name = 'Out of reach'
    await answer('milo', () =>
      data.submitCircle(form({ name, description: '', visibility: 'private' })),
    )
    const mine = await as('milo', () => data.loadCircles())
    const found = mine.find((one) => one.circle.name === name)!.circle
    const address = { owner: found.owner.did, key: addressKey(found) }
    expect(await questions(() => as('milo', () => data.loadCircle(address)))).toBe(1)

    await listenForUpdates()
    later(10)
    expect(await isOpenTo('milo')).toBe(true)
    expect(await questions(() => isOpenTo('milo'))).toBe(0)
  })
})
