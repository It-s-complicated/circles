import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DidString } from '@atproto/lex'
import { createRequestEvent } from '@solidjs/web'
import { provideRequestEvent } from '@solidjs/web/storage'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import '../../network/local-only.ts'
import { SEED_CIRCLES } from '../../network/seed-data.ts'
import type { SeedUser } from '../../network/seed-data.ts'
import { seed } from '../../network/seed.ts'
import type { LocalNetwork } from '../../network/start.ts'
import { startLocalNetwork } from '../../network/start.ts'
import type { CircleAddress, ThreadAddress } from '../data/address.ts'

// Runs the server functions against a real PDS, as different people. The ports
// and origins are in .env.test.

const CIRCLE = 'Maple Street Supper Club'
const seeded = SEED_CIRCLES.find(({ name }) => name === CIRCLE)!
const secrets = [CIRCLE, seeded.description, ...seeded.threads.map(({ title }) => title)]

let dataDir: string
let network: LocalNetwork
// These read from the PDS as soon as they are imported, so it has to run first.
let data: typeof import('../data/api.ts')
let access: typeof import('./access.ts')
let dev: typeof import('./auth/dev.ts')
let circle: CircleAddress & { owner: DidString }
let thread: ThreadAddress

const dids = new Map<SeedUser, DidString>()

/** Runs a request as someone, or signed out. */
async function as<T>(user: SeedUser | null, run: () => Promise<T>): Promise<T> {
  const did = user && dids.get(user)!
  const viewer = new access.Access(did && { did, kind: 'dev' })
  const request = new Request('http://127.0.0.1:3120/')
  return provideRequestEvent(createRequestEvent(request, { locals: { access: viewer } }), run)
}

/** Everything a page can load, as text. */
async function everythingFor(user: SeedUser | null): Promise<string> {
  const loads: (() => Promise<unknown>)[] = [
    () => data.loadViewer(),
    () => data.loadCircles(),
    () => data.loadFeed('mine', 'new', 1),
    () => data.loadFeed('all', 'new', 1),
    () => data.loadFeed('all', 'top', 1),
    () => data.loadFeed('all', 'new', 2),
    () => data.loadCircle(circle),
    () => data.loadCircleThreads(circle, 'new', 1),
    () => data.loadThread(thread, 'new'),
    () => data.loadMembers(circle),
  ]
  const results = await Promise.all(loads.map((load) => as(user, load)))
  return JSON.stringify(results)
}

/** What the form gets back when a request is refused, or the response if it ended with one. */
async function answer(user: SeedUser | null, run: () => Promise<unknown>): Promise<unknown> {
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

function form(fields: Record<string, string>): FormData {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return body
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-access-'))
  network = await startLocalNetwork({ dataDir, plcPort: 3122, pdsPort: 3121 })
  await seed({ pdsUrl: network.pdsUrl, appOrigin: 'http://127.0.0.1:3120', wasSeeded: false })
  data = await import('../data/api.ts')
  access = await import('./access.ts')
  dev = await import('./auth/dev.ts')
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
  circle = { owner: summary.owner.did, key: summary.key }
  const page = await as('odessa', () => data.loadCircleThreads(circle, 'top', 1))
  const first = page!.threads[0]!
  thread = { ...circle, author: first.author.did, thread: first.key }
}, 60_000)

afterAll(async () => {
  const { stopPublicIndex } = await import('./index/public.ts')
  await stopPublicIndex()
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
    expect(seen).not.toContain(circle.key)
    expect(await as(user, () => data.loadCircle(circle))).toBeNull()
    expect(await as(user, () => data.loadCircleThreads(circle, 'new', 1))).toBeNull()
    expect(await as(user, () => data.loadThread(thread, 'new'))).toBeNull()
  })

  it('answers the same for a forbidden and an unknown address', async () => {
    const unknown = { ...circle, key: '3zzzzzzzzzzz2' }
    expect(await answer('petra', () => data.submitJoin(unknown, true))).toEqual(REFUSED)
    expect(await as('petra', () => data.loadCircle(unknown))).toBeNull()
  })

  it.each(['petra', null] as const)('takes nothing from %s', async (user) => {
    const attempts = [
      () => data.submitJoin(circle, true),
      () => data.submitThread(circle, form({ title: 'Hello', text: 'Let me in' })),
      () => data.submitComment(thread, null, form({ text: 'Let me in' })),
      () => data.submitVote(thread, null, 1),
      () => data.submitMember(circle, form({ handle: 'petra.test' })),
      () => data.submitMemberRemoval(circle, 'juno.test'),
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
    expect(await answer('juno', () => data.submitMemberRemoval(circle, 'milo.test'))).toEqual(
      REFUSED,
    )
  })

  it('stays out of public repos when people use it', async () => {
    const title = 'A thread nobody else may hear about'
    expect(
      await answer('juno', () => data.submitThread(circle, form({ title, text: 'Shh' }))),
    ).toMatchObject({ status: 302 })
    const page = await as('odessa', () => data.loadCircleThreads(circle, 'new', 1))
    const written = page!.threads.find((found) => found.title === title)!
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

    const exports = await Promise.all([circle.owner, written.author.did].map(publicRepo))
    for (const repo of exports) {
      expect(repo).not.toContain('at:space')
      expect(repo).not.toContain(title)
    }
  })

  it('refuses targets from another circle', async () => {
    const elsewhere = await as('odessa', () => data.loadFeed('all', 'top', 1))
    const other = elsewhere.threads.find(({ commentCount }) => commentCount > 0)!
    const mixed = { ...circle, author: other.author.did, thread: other.key }
    expect(await as('odessa', () => data.loadThread(mixed, 'new'))).toBeNull()
    expect(
      await answer('odessa', () => data.submitComment(mixed, null, form({ text: 'Wrong room' }))),
    ).toEqual(REFUSED)
    expect(await answer('odessa', () => data.submitVote(thread, other.uri, 1))).toEqual(REFUSED)

    const publicAddress = {
      owner: other.circle.owner.did,
      key: other.circle.key,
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
    await as('odessa', () => data.submitMemberRemoval(circle, 'milo.test'))

    const seen = await everythingFor('milo')
    for (const secret of secrets) expect(seen).not.toContain(secret)
    expect(seen).not.toContain(circle.key)
    expect(await answer('milo', () => data.submitVote(thread, null, -1))).toEqual(REFUSED)
    expect(
      await answer('milo', () => data.submitComment(thread, null, form({ text: 'Still here' }))),
    ).toEqual(REFUSED)
    // What he wrote left with him.
    expect(await everythingFor('odessa')).not.toContain('Our secret')

    await as('odessa', () => data.submitMember(circle, form({ handle: '@milo.test' })))
    expect(await as('milo', () => data.loadCircle(circle))).not.toBeNull()
  })

  it('lets a newly added person in', async () => {
    expect(await as('petra', () => data.loadCircle(circle))).toBeNull()
    await as('odessa', () => data.submitMember(circle, form({ handle: 'petra.test' })))
    const viewer = await as('petra', () => data.loadViewer())
    expect(viewer!.circles.map(({ name }) => name)).toContain(CIRCLE)
    await as('odessa', () => data.submitMemberRemoval(circle, 'petra.test'))
    expect(await as('petra', () => data.loadCircle(circle))).toBeNull()
  })
})

/** An account's whole public repo, the way any other server gets it. */
async function publicRepo(did: DidString): Promise<string> {
  const response = await fetch(`${network.pdsUrl}/xrpc/com.atproto.sync.getRepo?did=${did}`)
  return Buffer.from(await response.arrayBuffer()).toString('latin1')
}
