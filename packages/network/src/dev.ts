// `pnpm dev`: the apps on this machine, with a PLC directory and a PDS for them.
//
//   node dev.ts solid effect              both apps on one network
//   node dev.ts solid effect --isolated   the same, but each with its own
//   node dev.ts solid effect --two        both on a network with a second PDS
//   node dev.ts effect --built            what `pnpm build` made
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import type { AppName, Launch } from './launch.ts'
import { isAppName, root, runUntilStopped } from './launch.ts'
import { isolatedPorts, ports } from './ports.ts'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    isolated: { type: 'boolean' },
    two: { type: 'boolean' },
    built: { type: 'boolean' },
  },
})
const names = positionals.filter(isAppName)
if (names.length === 0 || names.length < positionals.length) {
  throw new Error('Name the apps to run: solid, effect or both')
}

// Set by `dev-https`, which serves the ports to other devices (see the README).
const origins: Record<string, string | undefined> = JSON.parse(
  process.env['DEV_HTTPS_ORIGINS'] ?? '{}',
)
const isShared = Object.keys(origins).length > 0
if (values.two && (values.isolated || isShared)) {
  throw new Error('A second PDS only works on this machine, with one network for both apps')
}

function launchOf(name: string, apps: AppName[], network: { pds: number; plc: number }): Launch {
  const pdsOrigin = origins[network.pds]
  if (isShared && !pdsOrigin) {
    throw new Error(`Share the PDS as well: --map ${network.pds}:${network.pds + 10_000}`)
  }
  return {
    // Accounts remember their PDS's address, so a network that other devices reach is a separate one.
    dataDir: join(root, '.data', isShared ? `${name}-https` : name),
    pdsPort: network.pds,
    plcPort: network.plc,
    pdsOrigin,
    apps: apps.map((app) => ({ name: app, port: ports[app], origin: origins[ports[app]] })),
    isBuilt: values.built ?? false,
  }
}

await runUntilStopped(
  values.isolated
    ? names.map((name) => launchOf(name, [name], isolatedPorts[name]))
    : values.two
      ? [{ ...launchOf('two', names, ports), secondPdsPort: ports.secondPds }]
      : [launchOf('shared', names, ports)],
)
