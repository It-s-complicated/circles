import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import type { Shortcuts } from './local-only.ts'
import { addShortcuts } from './local-only.ts'
import type { Network } from './network.ts'
import { startNetwork } from './network.ts'
import { seed } from './seed.ts'
import { circles, circlesElsewhere } from './world.ts'

export const root = fileURLToPath(new URL('../../../', import.meta.url))

export type AppName = 'solid' | 'effect'
export const isAppName = (name: string | undefined): name is AppName =>
  name === 'solid' || name === 'effect'

export type AppOptions = {
  name: AppName
  port: number
  /** Where browsers reach it, when that is behind an https proxy. */
  origin?: string | undefined
}

export type Launch = {
  /** Holds everything: accounts, repos, the PLC log and each app's index. */
  dataDir: string
  pdsPort: number
  plcPort: number
  /** Where browsers reach the PDS, when that is behind an https proxy. */
  pdsOrigin?: string | undefined
  /** Also starts a second PDS here, with a few people of its own. */
  secondPdsPort?: number | undefined
  apps: AppOptions[]
  /** Runs what `pnpm build` made instead of the dev servers. */
  isBuilt?: boolean
  /** Keeps Vite's caches here, so that this can run next to `pnpm dev`. */
  cacheDir?: string
  /** Also keeps what each app prints here, in a file like `effect.log`. */
  logsDir?: string
  /** Whether to leave out a line that an app prints, because a test makes it say that. */
  isExpected?: ((line: string) => boolean) | undefined
}

export type Running = {
  network: Network
  /** Resolves with an exit code as soon as one of the apps stops by itself. */
  stopped: Promise<number>
  /** Stops the apps, then the network. */
  close(): Promise<void>
}

/**
 * Runs one PLC directory and a PDS, or two, with the seeded circles, and the
 * apps on top of it. Aborting `signal` while it starts closes everything and rejects.
 */
export async function launch(options: Launch, signal?: AbortSignal): Promise<Running> {
  const { dataDir, pdsOrigin, pdsPort } = options
  const shortcuts: Shortcuts = {}
  if (pdsOrigin) shortcuts[pdsOrigin] = `http://localhost:${pdsPort}`
  for (const { origin, port } of options.apps) {
    if (origin) shortcuts[origin] = `http://127.0.0.1:${port}`
  }
  addShortcuts(shortcuts)

  const network = await startNetwork(options)
  const children: ChildProcess[] = []
  const close = async () => {
    await Promise.all(children.map(stop))
    await network.close()
  }
  try {
    signal?.throwIfAborted()
    // Closing the PDS ends the seeding. The next start completes it.
    await unlessAborted(seedOnce(dataDir, network), signal)
    for (const app of options.apps) children.push(startApp(app, options, network, shortcuts))
    const stopped = Promise.race(
      children.map(async (child) => {
        const [code]: unknown[] = await once(child, 'exit')
        return typeof code === 'number' ? code : 1
      }),
    )
    await unlessAborted(
      Promise.all(options.apps.map(({ port }, index) => waitUntilReady(port, children[index]!))),
      signal,
    )
    return { network, stopped, close }
  } catch (error) {
    await close()
    throw error
  }
}

/** Waits for `work`, but no longer than until `signal` is aborted. */
async function unlessAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  const aborted = Promise.withResolvers<never>()
  const onAbort = () => aborted.reject(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await Promise.race([work, aborted.promise])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

/** Signing in as everyone takes a while, so that only happens when there are circles to add. */
async function seedOnce(dataDir: string, network: Network): Promise<void> {
  const marker = join(dataDir, 'seeded.json')
  const expected = network.second ? [...circles, ...circlesElsewhere] : circles
  const names = JSON.stringify(expected.map(({ name }) => name))
  if (existsSync(marker) && (await readFile(marker, 'utf8')) === names) return
  console.log('Seeding people and circles…')
  await seed(network)
  await writeFile(marker, names)
}

function startApp(app: AppOptions, options: Launch, network: Network, shortcuts: Shortcuts) {
  const { name, port } = app
  const cwd = join(root, 'apps', name)
  const origin = app.origin ?? `http://127.0.0.1:${port}`
  const database = join(options.dataDir, `${name}.db`)
  const dev = [
    join(cwd, 'node_modules/.bin/vp'),
    'dev',
    '--host=127.0.0.1',
    `--port=${port}`,
    '--strictPort',
    '--clearScreen=false',
    ...(options.cacheDir ? ['--bypass-lock'] : []),
  ] as const
  // The apps don't share code, and that includes the names of most settings.
  const { built, env } = {
    solid: {
      built: ['node', 'dist/server/node.js'] as const,
      env: {
        APP_ORIGIN: origin,
        DATABASE_PATH: database,
        LOCAL_NETWORK: 'true',
      },
    },
    effect: {
      built: ['node', 'server.ts'] as const,
      env: {
        PUBLIC_URL: origin,
        DATABASE_FILE: database,
        // Vite only answers to names it knows.
        __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: new URL(origin).hostname,
      },
    },
  }[name]
  const [command, ...args] = options.isBuilt ? built : dev
  const child = spawn(command, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...(process.stdout.isTTY && { FORCE_COLOR: '1' }),
      NODE_ENV: options.isBuilt ? 'production' : 'development',
      NODE_OPTIONS: `--import=${new URL('local-only.ts', import.meta.url).href}`,
      PLC_URL: network.plcUrl,
      PDS_URL: network.pdsPublicUrl,
      PDS_INTERNAL_URL: network.pdsUrl,
      ...(network.second && {
        OTHER_PDS_URLS: network.second.pdsUrl,
        // Vite only passes on names like this one. The development sign-in lists more people then.
        VITE_SECOND_PDS: 'true',
      }),
      PORT: String(port),
      PUBLIC_ORIGINS: JSON.stringify(shortcuts),
      ...env,
      ...(options.cacheDir && { VITE_CACHE_DIR: join(options.cacheDir, name) }),
    },
  })
  if (options.logsDir) mkdirSync(options.logsDir, { recursive: true })
  const log = options.logsDir && createWriteStream(join(options.logsDir, `${name}.log`))
  for (const [from, to] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ] as const) {
    createInterface(from).on('line', (line) => {
      if (!options.isExpected?.(line)) to.write(`${name.padEnd(6)} │ ${line}\n`)
      if (log) log.write(`${line}\n`)
    })
  }
  if (log) child.once('close', () => log.end())
  return child
}

/** Both apps start with their first request, so this also makes that one. */
async function waitUntilReady(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline && !hasExited(child)) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (response.ok) return
    } catch {
      // Not listening yet.
    }
    await setTimeout(200)
  }
  throw new Error(`The app on port ${port} ${hasExited(child) ? 'stopped' : "didn't get ready"}`)
}

const hasExited = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null

async function stop(child: ChildProcess): Promise<void> {
  if (hasExited(child)) return
  const exited = once(child, 'exit')
  child.kill()
  await exited
}

/** Keeps it running until an app stops, or until this process is asked to. */
export async function runUntilStopped(launches: Launch[]): Promise<void> {
  const stopping = new AbortController()
  const { signal } = stopping
  const asked = new Promise<number>((resolve) => {
    signal.addEventListener('abort', () => resolve(0), { once: true })
  })
  process.once('SIGINT', () => stopping.abort())
  process.once('SIGTERM', () => stopping.abort())
  const running: Running[] = []
  try {
    for (const options of launches) {
      running.push(await launch(options, signal))
      for (const { name, origin, port } of options.apps) {
        console.log(`${name.padEnd(6)} │ Ready at ${origin ?? `http://127.0.0.1:${port}`}`)
      }
    }
    process.exitCode = await Promise.race([asked, ...running.map(({ stopped }) => stopped)])
  } catch (error) {
    // Asked to stop while it was still starting: that isn't a failure.
    if (!signal.aborted) throw error
  } finally {
    await Promise.all(running.map((one) => one.close()))
  }
}
