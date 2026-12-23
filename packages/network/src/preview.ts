// The container for a preview: both built apps on one seeded network. It keeps
// nothing outside the container, so a redeploy starts over.
//
//   node preview.ts          both apps
//   node preview.ts solid    one app, for the older containers with only that one
import { join } from 'node:path'

import type { AppName } from './launch.ts'
import { isAppName, root, runUntilStopped } from './launch.ts'
import { isolatedPorts, ports } from './ports.ts'

const only = process.argv[2]
if (only !== undefined && !isAppName(only)) throw new Error('Name one app: solid or effect')
const names: AppName[] = only ? [only] : ['solid', 'effect']
const network = only ? isolatedPorts[only] : ports

/** Coolify lists the deployment's domains in the order they were set up: the apps, then the PDS. */
const origins = (process.env['COOLIFY_URL'] ?? '')
  .split(',')
  .filter((url) => URL.canParse(url))
  .map((url) => `https://${new URL(url).host}`)
if (origins.length !== names.length + 1) {
  throw new Error(`COOLIFY_URL must name the addresses of ${names.join(', ')} and the PDS`)
}

process.env['LISTEN_ON'] = 'every interface'

await runUntilStopped([
  {
    dataDir: join(root, '.data/preview'),
    pdsPort: network.pds,
    plcPort: network.plc,
    pdsOrigin: origins.at(-1),
    apps: names.map((name, index) => ({ name, port: ports[name], origin: origins[index] })),
    isBuilt: true,
  },
])
