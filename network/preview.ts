// The container for preview deployments: the built app with its own seeded
// network. It keeps nothing outside the container, so a redeploy starts over.
import type { Origin } from './launch.ts'

/** Coolify lists the deployment's domains in the order they were set up: the app, then the PDS. */
const [appOrigin, pdsOrigin] = (process.env.COOLIFY_URL ?? '').split(',').map(toOrigin)
if (!appOrigin || !pdsOrigin) throw new Error('COOLIFY_URL must be "https://{app},https://{pds}"')

function toOrigin(url: string): Origin | undefined {
  return URL.canParse(url) ? `https://${new URL(url).host}` : undefined
}

process.env.PUBLIC_ORIGINS = JSON.stringify({
  [appOrigin]: 'http://localhost:3100',
  [pdsOrigin]: 'http://localhost:3101',
})
process.env.LISTEN_ON = 'every interface'

const { launch } = await import('./launch.ts')

await launch({
  dataDir: 'data/preview',
  appPort: 3100,
  pdsPort: 3101,
  plcPort: 3102,
  appOrigin,
  pdsOrigin,
  command: ['node', 'dist/server/node.js'],
})
