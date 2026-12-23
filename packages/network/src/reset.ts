// `pnpm reset`: deletes every local network, so that the next start seeds a new one.
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'

import { root } from './launch.ts'
import { isolatedPorts, ports } from './ports.ts'

for (const port of [ports.pds, isolatedPorts.solid.pds, isolatedPorts.effect.pds]) {
  const socket = connect(port, '127.0.0.1')
  const isRunning = await once(socket, 'connect').then(
    () => true,
    () => false,
  )
  socket.destroy()
  if (isRunning) throw new Error(`Stop \`pnpm dev\` first: port ${port} is in use`)
}
await rm(join(root, '.data'), { recursive: true, force: true })
console.log('Deleted the local networks. The next start seeds a new one.')
