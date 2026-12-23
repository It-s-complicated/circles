import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'

import { launch } from '../src/launch.ts'
import { startNetwork } from '../src/network.ts'
import { circles, people } from '../src/world.ts'

// What a start that doesn't finish leaves behind.

const ports = { plcPort: 3322, pdsPort: 3321 }
const pds = `http://localhost:${ports.pdsPort}`
let dataDir: string

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-startup-'))
})
afterEach(() => rm(dataDir, { recursive: true }))

const exists = async (name: string) => {
  const url = `${pds}/xrpc/com.atproto.identity.resolveHandle?handle=${name}.test`
  return (await fetch(url)).ok
}

const isListening = (port: number) =>
  fetch(`http://localhost:${port}/`).then(
    () => true,
    () => false,
  )

it('closes the PDS and the PLC directory when the lexicons cannot be published', async () => {
  const network = await startNetwork({ dataDir, ...ports })
  await network.close()
  // The account that holds them is gone, though the state still names it.
  await rm(join(dataDir, 'pds'), { recursive: true })
  await expect(startNetwork({ dataDir, ...ports })).rejects.toThrow('Invalid identifier')
  expect([await isListening(ports.pdsPort), await isListening(ports.plcPort)]).toEqual([
    false,
    false,
  ])
})

it('stops in the middle of seeding when asked to, and completes it the next time', async () => {
  const stopping = new AbortController()
  const launching = launch({ dataDir, ...ports, apps: [] }, stopping.signal)
  const outcome = launching.catch((error: unknown) => error)
  await vi.waitFor(async () => expect(await exists(people[0].name)).toBe(true), {
    timeout: 20_000,
    interval: 20,
  })
  stopping.abort(new Error('Enough'))
  expect(await outcome).toMatchObject({ message: 'Enough' })
  expect(await isListening(ports.pdsPort)).toBe(false)
  const marker = join(dataDir, 'seeded.json')
  await expect(readFile(marker)).rejects.toThrow('ENOENT')

  const running = await launch({ dataDir, ...ports, apps: [] })
  await running.close()
  expect(JSON.parse(await readFile(marker, 'utf8'))).toHaveLength(circles.length)
})
