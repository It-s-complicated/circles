import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import type { AtUriString, DidString } from '@atproto/lex'
import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import type { Network } from '@circles/network/network'
import { startNetwork } from '@circles/network/network'
import { seed } from '@circles/network/seed'
import { devPassword, handleOf } from '@circles/network/world'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vite-plus/test'

import { posts, publicRepos, threads } from '../db/schema.ts'

// Starts the public index over what an earlier run left behind.

const ports = { pdsPort: 3123, plcPort: 3124, secondPdsPort: 3125 }
const GONE: DidString = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'

let dataDir: string
let network: Network
let publicIndex: typeof import('./public.ts')
let db: typeof import('../db/client.ts').db

async function didOf(name: 'milo' | 'odessa' | 'zoe'): Promise<DidString> {
  const url = `${network.pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=${handleOf(name)}`
  const { did }: { did: DidString } = await (await fetch(url)).json()
  return did
}

const oldThread = (did: DidString): AtUriString => `at://${did}/garden.msg.thread/old`
const hasOldThread = (did: DidString) =>
  db
    .select()
    .from(threads)
    .where(eq(threads.uri, oldThread(did)))
    .all().length === 1

const titles = () =>
  db
    .select({ title: threads.title })
    .from(threads)
    .all()
    .map(({ title }) => title)

const signIn = (name: 'milo' | 'odessa') =>
  PasswordSession.login({
    service: network.pdsUrl,
    identifier: handleOf(name),
    password: devPassword,
  })

/** Starts a thread in a circle that doesn't exist, which the index doesn't mind. */
async function write(name: 'milo' | 'odessa', title: string): Promise<string> {
  const session = await signIn(name)
  const { body } = await new Client(session).createRecord({
    $type: 'garden.msg.thread',
    group: `at://${session.did}/garden.msg.group/any`,
    title,
    publishedAt: '2026-12-25T10:00:00.000Z',
  })
  return body.commit!.rev
}

/** Events come in order, so once something new is there, all before it was handled. */
async function caughtUp(marker: string): Promise<void> {
  await write('odessa', marker)
  await vi.waitFor(() => expect(titles()).toContain(marker), { timeout: 20_000, interval: 50 })
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-public-'))
  network = await startNetwork({ dataDir, ...ports })
  await seed(network)
  vi.stubEnv('PDS_URL', network.pdsUrl)
  vi.stubEnv('PLC_URL', network.plcUrl)
  vi.stubEnv('OTHER_PDS_URLS', network.second!.pdsUrl)
  ;({ db } = await import('../db/client.ts'))
}, 60_000)

afterEach(() => vi.restoreAllMocks())

afterAll(async () => {
  await publicIndex.stopPublicIndex()
  await network.close()
  await rm(dataDir, { recursive: true })
})

it('keeps what someone wrote who moved to a PDS that is off, until that one is back', async () => {
  const zoe = await didOf('zoe')
  // Both were on the first PDS when the app last ran.
  for (const did of [zoe, GONE]) {
    db.insert(publicRepos).values({ did, pds: network.pdsUrl }).run()
    db.insert(threads)
      .values({
        uri: oldThread(did),
        circleUri: `at://${did}/garden.msg.group/old`,
        authorDid: did,
        title: 'From before',
        publishedAt: '2026-12-01T10:00:00.000Z',
      })
      .run()
  }
  await network.second!.stop()
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  try {
    publicIndex = await import('./public.ts')
    await publicIndex.publicIndexReady
    expect(logged).toHaveBeenCalled()
    expect({ zoe: hasOldThread(zoe), gone: hasOldThread(GONE) }).toEqual({ zoe: true, gone: false })
  } finally {
    // The app tries again every few seconds until it's back.
    await network.second!.start()
  }
  for (const [line] of logged.mock.calls) {
    expect(line).toMatch(/^Public circles could not be read, trying again: .*ECONNREFUSED/)
  }
  logged.mockRestore()
  // The other PDS has the last word: this thread isn't in her repo.
  await vi.waitFor(() => expect(hasOldThread(zoe)).toBe(false), { timeout: 20_000, interval: 100 })
}, 40_000)

it('counts a commit as indexed once all of its records are', async () => {
  await caughtUp('Before both')
  const { didResolver } = await import('../network.ts')
  const session = await signIn('odessa')
  const original = didResolver.resolve.bind(didResolver)
  let lookups = 0
  vi.spyOn(didResolver, 'resolve').mockImplementation(async (did, options) => {
    if (did === session.did) {
      lookups += 1
      await setTimeout(200)
    }
    return original(did, options)
  })
  const uri: AtUriString = `at://${session.did}/garden.msg.thread/both`
  const createdAt = '2026-12-25T10:00:00.000Z'
  const response = await session.fetchHandler('/xrpc/com.atproto.repo.applyWrites', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      repo: session.did,
      writes: [
        {
          $type: 'com.atproto.repo.applyWrites#create',
          collection: 'garden.msg.thread',
          rkey: 'both',
          value: {
            $type: 'garden.msg.thread',
            group: `at://${session.did}/garden.msg.group/any`,
            title: 'Both or nothing',
            publishedAt: createdAt,
          },
        },
        {
          $type: 'com.atproto.repo.applyWrites#create',
          collection: 'garden.msg.post',
          rkey: 'both',
          value: {
            $type: 'garden.msg.post',
            thread: uri,
            textContent: 'The opening post.',
            createdAt,
          },
        },
      ],
    }),
  })
  const { commit }: { commit: { rev: string } } = await response.json()
  await publicIndex.commitIndexed(session.did, commit.rev)
  expect(lookups).toBe(1)
  expect(titles()).toContain('Both or nothing')
  expect(db.select().from(posts).where(eq(posts.threadUri, uri)).all()).toHaveLength(1)
}, 40_000)

it('ignores what someone writes on a PDS that they have left', async () => {
  const { didResolver } = await import('../network.ts')
  const milo = await didOf('milo')
  const before = await didResolver.resolve(milo)
  const after = JSON.parse(
    JSON.stringify(before).replaceAll(network.pdsUrl, network.second!.pdsUrl),
  )
  const original = didResolver.resolve.bind(didResolver)
  // The cache doesn't know about the move yet.
  vi.spyOn(didResolver, 'resolve').mockImplementation(async (did, options) => {
    if (did !== milo) return original(did, options)
    return options?.noCache ? after : before
  })
  const rev = await write('milo', 'By milo')
  await caughtUp('After milo')
  expect(titles()).not.toContain('By milo')
  // It doesn't count as indexed either, or what comes from the new PDS could be skipped.
  const first = await Promise.race([
    publicIndex.commitIndexed(milo, rev).then(() => 'indexed'),
    setTimeout(500, 'waiting'),
  ])
  expect(first).toBe('waiting')
}, 40_000)

it('keeps what someone wrote who moves while their old PDS is answering', async () => {
  const { didResolver } = await import('../network.ts')
  const milo = await didOf('milo')
  const byMilo = () => db.select().from(threads).where(eq(threads.authorDid, milo)).all().length
  const count = byMilo()
  expect(count).toBeGreaterThan(0)
  const before = await didResolver.resolve(milo)
  const after = JSON.parse(
    JSON.stringify(before).replaceAll(network.pdsUrl, network.second!.pdsUrl),
  )
  const original = didResolver.resolve.bind(didResolver)
  let lookups = 0
  vi.spyOn(didResolver, 'resolve').mockImplementation(async (did, options) => {
    if (did !== milo) return original(did, options)
    lookups += 1
    return lookups === 1 ? before : after
  })
  // The old PDS says that he's gone, and the first lookup still names it.
  const session = await signIn('milo')
  const response = await session.fetchHandler('/xrpc/com.atproto.server.deactivateAccount', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  expect(response.status).toBe(200)
  await caughtUp('After the move')
  expect(lookups).toBeGreaterThan(0)
  expect(byMilo()).toBe(count)
}, 40_000)

it('lets nobody sign in while it is unclear where they are', async () => {
  const { startSignIn } = await import('../auth/sign-in.ts')
  const { didResolver } = await import('../network.ts')
  const start = async () => (await startSignIn('zoe.elsewhere', '/')).headers.get('location')
  expect(await start()).toMatch(`${network.second!.pdsUrl}/oauth/authorize`)
  vi.spyOn(didResolver, 'resolve').mockRejectedValue(new Error('No answer'))
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  expect(await start()).toMatch('/sign-in?error=sign-in')
  expect(logged.mock.calls).toEqual([
    ['An account that wants to sign in could not be looked up: Error'],
  ])
})
