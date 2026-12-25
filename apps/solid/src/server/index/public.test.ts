import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AtUriString, DidString } from '@atproto/lex'
import type { Network } from '@circles/network/network'
import { startNetwork } from '@circles/network/network'
import { seed } from '@circles/network/seed'
import { handleOf } from '@circles/network/world'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vite-plus/test'

import { publicRepos, threads } from '../db/schema.ts'

// Starts the public index over what an earlier run left behind.

const ports = { pdsPort: 3123, plcPort: 3124, secondPdsPort: 3125 }
const GONE: DidString = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'

let dataDir: string
let network: Network
let publicIndex: typeof import('./public.ts')
let db: typeof import('../db/client.ts').db

async function didOf(name: 'milo' | 'zoe'): Promise<DidString> {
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

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-public-'))
  network = await startNetwork({ dataDir, ...ports })
  await seed(network)
  vi.stubEnv('PDS_URL', network.pdsUrl)
  vi.stubEnv('PLC_URL', network.plcUrl)
  vi.stubEnv('OTHER_PDS_URLS', network.second!.pdsUrl)
  ;({ db } = await import('../db/client.ts'))
}, 60_000)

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
  try {
    publicIndex = await import('./public.ts')
    await publicIndex.publicIndexReady
    expect({ zoe: hasOldThread(zoe), gone: hasOldThread(GONE) }).toEqual({ zoe: true, gone: false })
  } finally {
    await network.second!.start()
  }
  // The other PDS has the last word: this thread isn't in her repo.
  await vi.waitFor(() => expect(hasOldThread(zoe)).toBe(false), { timeout: 20_000, interval: 100 })
}, 40_000)

it('lets nobody sign in while it is unclear where they are', async () => {
  const { startSignIn } = await import('../auth/sign-in.ts')
  const { didResolver } = await import('../network.ts')
  const signIn = async () => (await startSignIn('zoe.elsewhere', '/')).headers.get('location')
  expect(await signIn()).toMatch(`${network.second!.pdsUrl}/oauth/authorize`)
  const lookup = vi.spyOn(didResolver, 'resolve').mockRejectedValue(new Error('No answer'))
  expect(await signIn()).toMatch('/sign-in?error=sign-in')
  lookup.mockRestore()
})
