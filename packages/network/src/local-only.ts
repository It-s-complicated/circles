// Keeps this process on this machine. Load it with `node --import`, or import
// it before anything makes a request.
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

// The PLC and PDS listen on every interface, and have no option to change that.
// Previews need it: their proxy is another container.
intercept(Server.prototype, 'listen', (listen, server, args) => {
  const [port, ...rest] = args
  const isPortOnly = typeof port === 'number' && typeof rest[0] !== 'string'
  const isLoopback = process.env['LISTEN_ON'] !== 'every interface'
  return Reflect.apply(
    listen,
    server,
    isPortOnly && isLoopback ? [port, '127.0.0.1', ...rest] : args,
  )
})
syncBuiltinESMExports()

/**
 * Behind an HTTPS proxy, the apps and the PDS know each other by their public
 * origins. Requests between them take the loopback port instead.
 * `{ "https://pds.example": "http://localhost:3301" }`
 */
export type Shortcuts = Record<string, string>

const shortcuts: Shortcuts = JSON.parse(process.env['PUBLIC_ORIGINS'] ?? '{}')

/** For this process. Pass them on to an app's process as `PUBLIC_ORIGINS`. */
export function addShortcuts(more: Shortcuts): void {
  Object.assign(shortcuts, more)
}

const originalFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  const local = shortcuts[url.origin]
  if (!local) return originalFetch(input, init)
  // A new request leaves out a `dispatcher`. The one in atproto's safe fetch only
  // accepts the public origin, which this no longer is.
  const request = new Request(`${local}${url.pathname}${url.search}`, new Request(input, init))
  return originalFetch(request)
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
