// The container for a preview: both built apps on one seeded network. It keeps
// nothing outside the container, so a redeploy starts over. With `--seed-only`
// it writes the data for that while its image is built.
import { join } from 'node:path'

import { launch, root, runUntilStopped } from './launch.ts'
import { ports } from './ports.ts'

const apps = ['solid', 'effect'] as const
const isSeedOnly = process.argv.includes('--seed-only')

/** Coolify lists the deployment's domains in the order they were set up: the apps, then the PDS. */
const origins = (process.env['COOLIFY_URL'] ?? '')
  .split(',')
  .filter((url) => URL.canParse(url))
  .map((url) => `https://${new URL(url).host}`)
if (origins.length !== apps.length + 1) {
  throw new Error(`COOLIFY_URL must name the addresses of ${apps.join(', ')} and the PDS`)
}

const network = {
  dataDir: join(root, '.data/preview'),
  pdsPort: ports.pds,
  plcPort: ports.plc,
  pdsOrigin: origins.at(-1),
}

if (isSeedOnly) {
  const seeded = await launch({ ...network, apps: [] })
  await seeded.close()
} else {
  process.env['LISTEN_ON'] = 'every interface'
  await runUntilStopped([
    {
      ...network,
      apps: apps.map((name, index) => ({ name, port: ports[name], origin: origins[index] })),
      isBuilt: true,
    },
  ])
}
