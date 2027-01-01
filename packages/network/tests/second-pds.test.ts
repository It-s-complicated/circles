import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toDatetimeString } from '@atproto/lex'
import type { SpaceClient } from '@atproto/lex-space'
import { afterAll, beforeAll, expect, it } from 'vite-plus/test'

import * as de from '../src/lexicons/de.ts'
import * as garden from '../src/lexicons/garden.ts'
import type { Network } from '../src/network.ts'
import { startNetwork } from '../src/network.ts'
import { seed } from '../src/seed.ts'
import type { PersonName } from '../src/world.ts'
import { circles, circlesElsewhere, handleOf } from '../src/world.ts'
import { localSpaces, members, openAsOwner, recordsIn, signIn } from './open.ts'

// What works between two PDSes, without the apps. Zoe and Ines live on the
// second one, everyone else on the first.

const ports = { plcPort: 3332, pdsPort: 3331, secondPdsPort: 3333 }
const circleSpace = de.einzelmensch.circles.circle
const { group, post } = garden.msg

let dataDir: string
let network: Network

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-second-'))
  network = await startNetwork({ dataDir, ...ports })
  await seed(network)
}, 60_000)

afterAll(async () => {
  await network.close()
  await rm(dataDir, { recursive: true })
})

const circleNamed = (name: string) =>
  [...circles, ...circlesElsewhere].find((circle) => circle.name === name)!
const didOf = async (name: PersonName) => (await signIn(network, name)).assertDid

/** A private circle as one of its members sees it. */
const openAs = async (name: PersonName, uri: SpaceClient['uri']) => {
  const { agent } = await signIn(network, name)
  return { space: localSpaces(network).openSpace(circleSpace, uri, { agent }) }
}

const resolve = async (pdsUrl: string, handle: string) => {
  const url = `${pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=${handle}`
  const { did }: { did?: string } = await (await fetch(url)).json()
  return did
}

it('finds names on both PDSes, whichever one is asked', async () => {
  const pdsUrls = [network.pdsUrl, network.second!.pdsUrl]
  for (const name of ['milo', 'zoe'] as const) {
    const did = await didOf(name)
    const answers = await Promise.all(pdsUrls.map((url) => resolve(url, handleOf(name))))
    expect(answers).toEqual([did, did])
  }
  for (const nobody of ['nobody.test', 'nobody.elsewhere', 'someone.example.com']) {
    const answers = await Promise.all(pdsUrls.map((url) => resolve(url, nobody)))
    expect(answers).toEqual([undefined, undefined])
  }
})

it.each(['The Borrowed Tent', 'The Long Way Round'])(
  'shows a member on the other PDS everything in %s',
  async (name) => {
    const opened = await openAsOwner(network, circleNamed(name))
    const all = await recordsIn(opened)
    const [near, far] =
      name === 'The Borrowed Tent' ? (['hal', 'zoe'] as const) : (['zoe', 'milo'] as const)
    for (const author of [near, far]) {
      const did = await didOf(author)
      const written = Object.keys(all).filter((key) => key.startsWith(`${did}/${post.$type}/`))
      expect(written.length, `posts by ${author}`).toBeGreaterThan(0)
    }
    expect(await recordsIn(await openAs(far, opened.space.uri))).toEqual(all)
  },
)

it('takes access from a member on the other PDS, and what they wrote leaves with them', async () => {
  const opened = await openAsOwner(network, circleNamed('The Borrowed Tent'))
  const zoe = await didOf('zoe')
  await opened.manager.removeMembers([zoe])
  expect(await members(opened)).not.toContain(zoe)
  await expect(recordsIn(await openAs('zoe', opened.space.uri))).rejects.toThrow('Space not found')
  const left = Object.keys(await recordsIn(opened))
  expect(left.length).toBeGreaterThan(0)
  expect(left.filter((key) => key.startsWith(zoe))).toEqual([])
})

it("keeps members out while the owner's PDS is off, but lets them write", async () => {
  const circle = await openAsOwner(network, circleNamed('The Long Way Round'))
  const { uri } = circle.space
  const zoe = await didOf('zoe')
  const milo = await openAs('milo', uri)
  await network.second!.stop()
  try {
    await expect(recordsIn(await openAs('milo', uri))).rejects.toThrow('fetchHandler')
    const written = {
      $type: 'garden.msg.thread' as const,
      group: `${uri}/${zoe}/${group.$type}/${circle.group.rkey}`,
      title: 'Written while Zoe was away',
      publishedAt: toDatetimeString(new Date()),
    }
    await milo.space.createRecord(written)
    // The first PDS and its people don't notice.
    const supper = await openAsOwner(network, circleNamed('Maple Street Supper Club'))
    expect(Object.keys(await recordsIn(supper)).length).toBeGreaterThan(0)
  } finally {
    await network.second!.start()
  }
  const records = await recordsIn(await openAsOwner(network, circleNamed('The Long Way Round')))
  expect(JSON.stringify(records)).toContain('Written while Zoe was away')
})

it('keeps both PDSes and what is on them after a restart', async () => {
  // Zoe's circle is on the second PDS, and has posts from both.
  const saved = async () => ({
    dids: [await didOf('milo'), await didOf('zoe')],
    records: await recordsIn(await openAsOwner(network, circleNamed('The Long Way Round'))),
  })
  const before = await saved()
  expect(Object.keys(before.records).length).toBeGreaterThan(0)
  await network.close()
  network = await startNetwork({ dataDir, ...ports })
  expect(await saved()).toEqual(before)
})
