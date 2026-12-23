// Keeps this process on this machine. Load it with `node --import`, before
// anything makes a request.
import dns from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'
import type { TcpSocketConnectOpts } from 'node:net'
import { Server, Socket } from 'node:net'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1'])

// No package here has a setting for "never leave this machine", and handles or
// DIDs that people enter can name any host.
intercept(Socket.prototype, 'connect', (connect, socket, args) => {
  // Node passes its own calls on as one array.
  const [first, second]: unknown[] = Array.isArray(args[0]) ? args[0] : args
  const host = isOptions(first) ? first.host : second
  const path = isOptions(first) && 'path' in first ? first.path : first
  // A string is a pipe's path, unless it is a port.
  const isIpc = typeof path === 'string' && Number.isNaN(Number(path))
  if (isIpc || typeof host !== 'string' || LOOPBACK.has(host)) {
    return Reflect.apply(connect, socket, args)
  }
  return socket.destroy(new Error(`${host} is not on this machine`))
})
dns.setServers(['127.0.0.1:9'])
dns.promises.setServers(['127.0.0.1:9'])
syncBuiltinESMExports()

// The PLC and PDS listen on every interface, and have no option to change that.
// Previews need it: their proxy is another container.
if (process.env.LISTEN_ON !== 'every interface') {
  intercept(Server.prototype, 'listen', (listen, server, args) => {
    const [port, ...rest] = args
    const isPortOnly = typeof port === 'number' && typeof rest[0] !== 'string'
    return Reflect.apply(listen, server, isPortOnly ? [port, '127.0.0.1', ...rest] : args)
  })
}

// Behind an HTTPS proxy, the app and the PDS know each other by their public
// origins. Requests between them take the loopback port instead.
// `{ "https://pds.example": "http://localhost:3101" }`
const origins: Record<string, string | undefined> = JSON.parse(process.env.PUBLIC_ORIGINS ?? '{}')
const originalFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  const local = origins[url.origin]
  if (!local) return originalFetch(input, init)
  const target = `${local}${url.pathname}${url.search}`
  return originalFetch(input instanceof Request ? new Request(target, input) : target, init)
}

function isOptions(value: unknown): value is Partial<TcpSocketConnectOpts> {
  return typeof value === 'object' && value !== null
}

function intercept<Target extends object>(
  target: Target,
  name: keyof Target,
  // oxlint-disable-next-line typescript/no-explicit-any -- any method, whatever it takes
  apply: (method: any, self: any, args: unknown[]) => unknown,
): void {
  const method: unknown = target[name]
  if (typeof method === 'function') Reflect.set(target, name, new Proxy(method, { apply }))
}
