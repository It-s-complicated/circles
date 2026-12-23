import { resolveTxt } from 'node:dns/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { listSpaces, MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import * as garden from '../src/lexicons/garden.ts'
import './local-only.ts'
import type { SeedUser } from './seed-data.ts'
import { SEED_CIRCLES, SEED_PASSWORD, SEED_USERS } from './seed-data.ts'
import { seed } from './seed.ts'
import type { LocalNetwork } from './start.ts'
import { startLocalNetwork } from './start.ts'

const ports = { plcPort: 3110, pdsPort: 3111 }
const appOrigin = 'http://127.0.0.1:3100'

/** Every public record of every account, by at-uri. This is all that the outside world can see. */
async function publicRecords(pdsUrl: string): Promise<Record<string, unknown>> {
  const records: Record<string, unknown> = {}
  const client = new Client({ service: pdsUrl })
  const response = await fetch(`${pdsUrl}/xrpc/com.atproto.sync.listRepos?limit=1000`)
  const { repos }: { repos: { did: `did:${string}:${string}` }[] } = await response.json()
  for (const { did } of repos) {
    const described = await fetch(`${pdsUrl}/xrpc/com.atproto.repo.describeRepo?repo=${did}`)
    const { collections }: { collections: `${string}.${string}.${string}`[] } =
      await described.json()
    for (const collection of collections) {
      let cursor: string | undefined
      do {
        const { body } = await client.listRecords(collection, { repo: did, limit: 100, cursor })
        for (const { uri, value } of body.records) records[uri] = value
        cursor = body.cursor
      } while (cursor)
    }
  }
  return records
}

describe('the seeded local network', () => {
  let dataDir: string
  let network: LocalNetwork
  let records: Record<string, unknown>

  const signIn = (name: SeedUser) =>
    PasswordSession.login({
      service: network.pdsUrl,
      identifier: `${name}.test`,
      password: SEED_PASSWORD,
    })

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'circles-network-'))
    network = await startLocalNetwork({ dataDir, ...ports })
    await seed({ pdsUrl: network.pdsUrl, appOrigin, wasSeeded: false })
    records = await publicRecords(network.pdsUrl)
  }, 60_000)

  afterAll(async () => {
    await network.close()
    await rm(dataDir, { recursive: true })
  })

  it('publishes the public circles', () => {
    const groups = Object.entries(records).filter(([uri]) => uri.includes(garden.msg.group.$type))
    const names = groups.map(([, record]) => garden.msg.group.$parse(record).name)
    const expected = SEED_CIRCLES.filter((circle) => !circle.private).map(({ name }) => name)
    expect(names.toSorted()).toEqual(expected.toSorted())
  })

  it('reveals nothing about private circles in public repos', () => {
    const published = JSON.stringify(records)
    expect(published).not.toContain('at:space')
    expect(published).not.toContain('de.einzelmensch.circles.circle')
    for (const circle of SEED_CIRCLES.filter((seeded) => seeded.private)) {
      expect(published).not.toContain(circle.name)
      for (const { title } of circle.threads) expect(published).not.toContain(title)
    }
  })

  it('keeps what people did when it is seeded again', async () => {
    const petra = await signIn('petra')
    const client = new Client(petra)
    const edited = await client.listRecords(garden.msg.post.$type, { repo: petra.did, limit: 1 })
    const uri = edited.body.records[0]!.uri
    const value = {
      ...garden.msg.post.$parse(edited.body.records[0]!.value),
      textContent: 'Edited by Petra',
    }
    await client.putRecord(value, uri.split('/').at(-1)!)

    await seed({ pdsUrl: network.pdsUrl, appOrigin, wasSeeded: true })
    records = { ...records, [uri]: value }
    expect(await publicRecords(network.pdsUrl)).toEqual(records)
  }, 60_000)

  it('finishes member lists that an interrupted run left out, and then leaves them alone', async () => {
    const [circle] = SEED_CIRCLES.filter((seeded) => seeded.private)
    const owner = await signIn(circle!.owner)
    const { spaces } = await new Client(owner).call(listSpaces, {
      spaceType: 'de.einzelmensch.circles.circle',
    })
    const own = spaces.find(({ space }) => space.startsWith(`at:space/${owner.did}/`))!
    const manager = await SpaceManager.open(owner, own.space, {
      policies: [MemberspacePolicyManager],
    })
    const members = await Array.fromAsync(manager.members())
    await manager.removeMembers(members.map(({ did }) => did))

    await seed({ pdsUrl: network.pdsUrl, appOrigin, wasSeeded: false })
    expect(await Array.fromAsync(manager.members())).toHaveLength(circle!.members.length)

    await manager.removeMembers([members[0]!.did])
    await seed({ pdsUrl: network.pdsUrl, appOrigin, wasSeeded: true })
    expect(await Array.fromAsync(manager.members())).toHaveLength(circle!.members.length - 1)
  }, 60_000)

  it('has no way to reach other machines, or to be reached', async () => {
    const attempts = ['https://plc.directory/', 'http://192.0.2.1/', 'http://[2001:db8::1]/']
    for (const url of attempts) {
      const error: unknown = await fetch(url).catch((reason: unknown) => reason)
      expect(error).toMatchObject({ cause: { message: expect.stringContaining('not on this') } })
    }
    await expect(resolveTxt('_atproto.example.com')).rejects.toThrow('queryTxt')
    const url = `${network.pdsUrl}/xrpc/com.atproto.identity.resolveHandle?handle=someone.example.com`
    expect((await fetch(url)).status).toBe(400)

    const listening = createServer().listen(3112)
    await once(listening, 'listening')
    expect(listening.address()).toMatchObject({ address: '127.0.0.1' })
    listening.close()
  })

  it('keeps its accounts and records after a restart', async () => {
    await network.close()
    network = await startLocalNetwork({ dataDir, ...ports })
    const sessions = await Promise.all(SEED_USERS.map((name) => signIn(name)))
    expect(sessions).toHaveLength(SEED_USERS.length)
    expect(await publicRecords(network.pdsUrl)).toEqual(records)
  }, 60_000)
})
