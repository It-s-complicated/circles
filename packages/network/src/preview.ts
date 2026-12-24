// The container for a preview: both built apps on one seeded network. It keeps
// nothing outside the container, so a redeploy starts over.
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

import { root, runUntilStopped } from './launch.ts'
import { ports } from './ports.ts'

const apps = ['solid', 'effect'] as const

try {
  await run()
} catch (error) {
  // Docker would restart it right away, over and over, and the deployment would
  // wait for that. Staying up lets the health check fail the deployment first.
  console.error(error)
  process.once('SIGTERM', () => process.exit(1))
  await setTimeout(180_000)
  process.exit(1)
}

async function run() {
  /** Coolify lists the deployment's domains in the order they were set up: the apps, then the PDS. */
  const origins = (process.env['COOLIFY_URL'] ?? '')
    .split(',')
    .filter((url) => URL.canParse(url))
    .map((url) => `https://${new URL(url).host}`)
  if (origins.length !== apps.length + 1) {
    throw new Error(`COOLIFY_URL must name the addresses of ${apps.join(', ')} and the PDS`)
  }

  process.env['LISTEN_ON'] = 'every interface'

  await runUntilStopped([
    {
      dataDir: join(root, '.data/preview'),
      pdsPort: ports.pds,
      plcPort: ports.plc,
      pdsOrigin: origins.at(-1),
      apps: apps.map((name, index) => ({ name, port: ports[name], origin: origins[index] })),
      isBuilt: true,
    },
  ])
}
