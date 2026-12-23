// The container for a preview: one built app with its own seeded network. It
// keeps nothing outside the container, so a redeploy starts over.
import { join } from 'node:path'

import { isAppName, root, runUntilStopped } from './launch.ts'
import { isolatedPorts, ports } from './ports.ts'

const name = process.argv[2]
if (!isAppName(name)) throw new Error('Name the app to run: solid or effect')

/** Coolify lists the deployment's domains in the order they were set up: the app, then the PDS. */
const [origin, pdsOrigin] = (process.env['COOLIFY_URL'] ?? '')
  .split(',')
  .map((url) => (URL.canParse(url) ? `https://${new URL(url).host}` : undefined))
if (!origin || !pdsOrigin) throw new Error('COOLIFY_URL must be "https://{app},https://{pds}"')

process.env['LISTEN_ON'] = 'every interface'

await runUntilStopped([
  {
    dataDir: join(root, '.data/preview'),
    pdsPort: isolatedPorts[name].pds,
    plcPort: isolatedPorts[name].plc,
    pdsOrigin,
    apps: [{ name, port: ports[name], origin }],
    isBuilt: true,
  },
])
