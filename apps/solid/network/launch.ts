import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import './local-only.ts'
import { seed } from './seed.ts'
import type { LocalNetwork } from './start.ts'
import { startLocalNetwork } from './start.ts'

export type Origin = `${string}://${string}`

export type Launch = {
  /** Holds everything: accounts, repos, the PLC log and the index. */
  dataDir: string
  /** Adds missing seed data to a network that was seeded before. */
  seedAgain?: boolean
  appPort: number
  pdsPort: number
  plcPort: number
  /** Where browsers reach the app. */
  appOrigin: Origin
  /** Where browsers reach the PDS, when that is behind an https proxy. */
  pdsOrigin?: Origin
  /** Starts the app. */
  command: [string, ...string[]]
}

/** Runs a PLC directory, a PDS with the seeded circles, and the app, until one of them stops. */
export async function launch(options: Launch): Promise<void> {
  const network = await startLocalNetwork({
    dataDir: options.dataDir,
    plcPort: options.plcPort,
    pdsPort: options.pdsPort,
    ...(options.pdsOrigin && { publicHost: new URL(options.pdsOrigin).host }),
  })
  try {
    // Interrupted seeding leaves no marker, and picks up where it stopped.
    const marker = join(options.dataDir, 'seeded')
    const wasSeeded = existsSync(marker)
    if (!wasSeeded || options.seedAgain) {
      console.log('Seeding people and circles…')
      await seed({ pdsUrl: network.pdsUrl, appOrigin: options.appOrigin, wasSeeded })
      await writeFile(marker, '')
    }
    process.exitCode = await runApp(options, network)
  } finally {
    await network.close()
  }
}

/** Runs the app until it stops, or until this process is asked to. */
async function runApp(options: Launch, network: LocalNetwork): Promise<number> {
  const [command, ...args] = options.command
  const app = spawn(command, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      APP_ORIGIN: options.appOrigin,
      PDS_URL: network.pdsUrl,
      PLC_URL: network.plcUrl,
      DATABASE_PATH: join(options.dataDir, 'index.db'),
      LOCAL_NETWORK: 'true',
      PORT: String(options.appPort),
      NODE_OPTIONS: `--import ${new URL('./local-only.ts', import.meta.url).href}`,
    },
  })
  let wasAsked = false
  const stop = () => {
    wasAsked = true
    app.kill()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const [code]: unknown[] = await once(app, 'exit')
  return wasAsked ? 0 : typeof code === 'number' ? code : 1
}

export function resetData(dataDir: string): Promise<void> {
  return rm(dataDir, { recursive: true, force: true })
}
