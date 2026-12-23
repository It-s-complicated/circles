// `pnpm dev`: everything on this machine. `--reset` starts over from the seed,
// `--seed` adds whatever seed data is missing.
import { parseArgs } from 'node:util'

import type { Origin } from './launch.ts'

const APP_PORT = 3100
const PDS_PORT = 3101
const PLC_PORT = 3102

const { values } = parseArgs({ options: { reset: { type: 'boolean' }, seed: { type: 'boolean' } } })

// Set by `dev-https`, which serves the ports to other devices (see docs/development.md).
const shared: Record<string, Origin | undefined> = JSON.parse(process.env.DEV_HTTPS_ORIGINS ?? '{}')
const appOrigin = shared[APP_PORT]
const pdsOrigin = shared[PDS_PORT]
if (appOrigin && !pdsOrigin) {
  throw new Error(`Share the PDS as well: dev-https --port ${APP_PORT} --map ${PDS_PORT}:13101`)
}
if (appOrigin && pdsOrigin) {
  process.env.PUBLIC_ORIGINS = JSON.stringify({
    [appOrigin]: `http://localhost:${APP_PORT}`,
    [pdsOrigin]: `http://localhost:${PDS_PORT}`,
  })
}

const { launch, resetData } = await import('./launch.ts')

// Accounts remember their PDS's address, so a shared network is a separate one.
const dataDir = pdsOrigin ? 'data/shared' : 'data/local'
if (values.reset) await resetData(dataDir)

await launch({
  dataDir,
  seedAgain: values.seed ?? false,
  appPort: APP_PORT,
  pdsPort: PDS_PORT,
  plcPort: PLC_PORT,
  appOrigin: appOrigin ?? `http://127.0.0.1:${APP_PORT}`,
  ...(pdsOrigin && { pdsOrigin }),
  command: ['vp', 'dev', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'],
})
