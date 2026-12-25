import { resolveTxt } from 'node:dns/promises'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@atproto/lex'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import * as de from '../src/lexicons/de.ts'
import * as garden from '../src/lexicons/garden.ts'
import { addShortcuts } from '../src/local-only.ts'
import type { Network } from '../src/network.ts'
import { startNetwork } from '../src/network.ts'
import { seed } from '../src/seed.ts'
import type { PersonName, SeedCircle } from '../src/world.ts'
import { circles, circlesElsewhere, people, peopleElsewhere, visitor } from '../src/world.ts'
import { localSpaces, members, openAsOwner, recordsIn, signIn } from './open.ts'

const ports = { plcPort: 3312, pdsPort: 3311 }
const circleSpace = de.einzelmensch.circles.circle
const { group, post, recommend, subscription } = garden.msg

type Did = `did:${string}:${string}`

let dataDir: string
let network: Network

/** Every public record of every account, by at-uri. This is all that the outside world can see. */
async function publicRecords(): Promise<Record<string, unknown>> {
  const records: Record<string, unknown> = {}
  const client = new Client({ service: network.pdsUrl })
  const response = await fetch(`${network.pdsUrl}/xrpc/com.atproto.sync.listRepos?limit=1000`)
  const { repos }: { repos: { did: Did }[] } = await response.json()
  for (const { did } of repos) {
    const described = await fetch(
      `${network.pdsUrl}/xrpc/com.atproto.repo.describeRepo?repo=${did}`,
    )
    const { collections }: { collections: `${string}.${string}.${string}`[] } =
      await described.json()
    // The space type is a public schema. It says nothing about any circle.
    for (const collection of collections.filter((name) => name !== 'com.atproto.lexicon.schema')) {
      let cursor: string | undefined
      do {
        const { body } = await client.listRecords(collection, {
          repo: did,
          limit: 100,
          ...(cursor && { cursor }),
        })
        for (const { uri, value } of body.records) records[uri] = value
        cursor = body.cursor
      } while (cursor)
    }
  }
  return records
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-network-'))
  network = await startNetwork({ dataDir, ...ports })
  await seed(network)
}, 60_000)

afterAll(async () => {
  await network.close()
  await rm(dataDir, { recursive: true })
})

describe('the seeded world', () => {
  it('only has conversations that could have happened', () => {
    const all = [...people, ...peopleElsewhere].map(({ name }) => name)
    const names = people.map(({ name }) => name)
    const worlds = [
      ...circles.map((circle) => ({ circle, residents: names })),
      ...circlesElsewhere.map((circle) => ({ circle, residents: all })),
    ]
    for (const { circle, residents } of worlds) {
      const inside = new Set<PersonName>([circle.owner, ...(circle.members ?? residents)])
      const outsiders = circle.followers.filter((name) => !inside.has(name))
      expect([circle.name, outsiders]).toEqual([circle.name, []])
      const authors = (posts: SeedCircle['threads'][number]['replies'] = []): PersonName[] =>
        posts.flatMap(({ author, replies }) => [author, ...authors(replies)])
      for (const thread of circle.threads) {
        expect(thread.at > circle.createdAt).toBe(true)
        for (const name of [thread.author, ...authors(thread.replies)]) {
          expect(inside).toContain(name)
          expect(name).not.toBe(visitor)
        }
      }
    }
  })

  it('publishes the public circles, and reveals nothing about the private ones', async () => {
    const records = await publicRecords()
    const names = Object.entries(records)
      .filter(([uri]) => uri.includes(`/${group.$type}/`))
      .map(([, record]) => group.$parse(record).name)
    const expected = circles.filter((circle) => !circle.members).map(({ name }) => name)
    expect(names).toHaveLength(expected.length)
    expect(new Set(names)).toEqual(new Set(expected))

    const published = JSON.stringify(records)
    expect(published).not.toContain('at:space')
    expect(published).not.toContain(circleSpace.$spaceType)
    for (const circle of circles.filter((seeded) => seeded.members)) {
      expect(published).not.toContain(circle.name)
      for (const { title } of circle.threads) expect(published).not.toContain(title)
    }
  })

  it('lets members in whether or not they follow the circle', async () => {
    const surprise = circles.find(({ name }) => name === 'Surprise for Petra')!
    const opened = await openAsOwner(network, surprise)
    const juno = (await signIn(network, 'juno')).assertDid
    expect(await members(opened)).toContain(juno)
    const written = Object.keys(await recordsIn(opened)).filter((key) => key.startsWith(juno))
    expect(written.some((key) => key.includes(post.$type))).toBe(true)
    expect(written.some((key) => key.includes(subscription.$type))).toBe(false)
  })
})

describe('seeding again', () => {
  it('keeps what people changed', async () => {
    const petra = await signIn(network, 'petra')
    const [edited] = (await petra.listRecords(post.$type, { limit: 1 })).body.records
    const value = {
      ...post.$parse(edited!.value),
      $type: 'garden.msg.post' as const,
      textContent: 'Edited by Petra',
    }
    await petra.putRecord(value, edited!.uri.split('/').at(-1)!)
    const [vote] = (await petra.listRecords(recommend.$type, { limit: 1 })).body.records
    await petra.deleteRecord(recommend.$type, vote!.uri.split('/').at(-1)!)
    const kazoos = await openAsOwner(
      network,
      circles.find(({ name }) => name === 'The Velvet Kazoos')!,
    )
    await kazoos.manager.removeMembers([(await signIn(network, 'hal')).assertDid])

    const before = [await publicRecords(), await members(kazoos), await recordsIn(kazoos)]
    await seed(network)
    expect([await publicRecords(), await members(kazoos), await recordsIn(kazoos)]).toEqual(before)
  })

  it('completes a circle that an interrupted run left halfway', async () => {
    const circle = circles.find(({ name }) => name === 'Maple Street Supper Club')!
    const opened = await openAsOwner(network, circle)
    const whole = await recordsIn(opened)
    // It got as far as making the space.
    for (const name of circle.members!) {
      const { agent } = await signIn(network, name)
      await localSpaces(network).openSpace(circleSpace, opened.space.uri, { agent }).clearRecords()
    }
    await opened.space.clearRecords()
    await opened.manager.removeMembers(await members(opened))
    await seed(network)
    expect(await members(opened)).toHaveLength(circle.members!.length)
    expect(await recordsIn(await openAsOwner(network, circle))).toEqual(whole)
  })
})

describe('the network', () => {
  it('has no way to reach other machines, or to be reached', async () => {
    const attempts = ['https://plc.directory/', 'http://192.0.2.1/', 'http://[2001:db8::1]/']
    for (const url of attempts) {
      const error: unknown = await fetch(url).catch((reason: unknown) => reason)
      expect(error).toMatchObject({ cause: { message: expect.stringContaining('not on this') } })
    }
    await expect(resolveTxt('_atproto.example.com')).rejects.toThrow('queryTxt')
    const url = `${network.pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=someone.example.com`
    expect((await fetch(url)).status).toBe(400)

    const listening = createServer().listen(3313)
    await once(listening, 'listening')
    expect(listening.address()).toMatchObject({ address: '127.0.0.1' })
    listening.close()
  })

  it('reaches its public names on this machine, and follows no redirect away from it', async () => {
    const server = createHttpServer((request, response) => {
      if (request.url === '/away') response.writeHead(302, { location: 'https://elsewhere.test' })
      response.write(`${request.method} ${request.url} `)
      request.pipe(response)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it listens on a port
    const { port } = server.address() as AddressInfo
    addShortcuts({ 'https://circles.invalid': `http://127.0.0.1:${port}` })
    const answer = await fetch('https://circles.invalid/oauth/token?a=1', {
      method: 'POST',
      body: 'code',
    })
    expect(await answer.text()).toBe('POST /oauth/token?a=1 code')
    // atproto's safe fetch brings a dispatcher that only lets the public origin through.
    const picky: RequestInit & { dispatcher: object } = {
      dispatcher: {
        dispatch() {
          throw new Error('Not a service of this app')
        },
      },
    }
    expect((await fetch('https://circles.invalid/', picky)).status).toBe(200)
    await expect(fetch('https://circles.invalid/away')).rejects.toMatchObject({
      cause: { message: 'elsewhere.test is not on this machine' },
    })
    server.close()
  })

  it('keeps its accounts and records after a restart', async () => {
    const before = await publicRecords()
    await network.close()
    network = await startNetwork({ dataDir, ...ports })
    expect(await Promise.all(people.map(({ name }) => signIn(network, name)))).toHaveLength(
      people.length,
    )
    expect(await publicRecords()).toEqual(before)
  })
})
