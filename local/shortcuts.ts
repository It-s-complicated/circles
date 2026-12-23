import { Config, Effect, Option, Schema } from 'effect'

const Shortcuts = Schema.Record(Schema.String, Schema.String)
type Shortcuts = typeof Shortcuts.Type

const loopback = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * Keeps every request of the local network on this machine.
 *
 * Over HTTPS the app and the PDS find each other by the names browsers use, as
 * OAuth and DID documents ask for. Those names lead to a proxy that only lets
 * people's devices in, or don't resolve here at all. So requests to them go to
 * where that server really listens: the keys are origins, the values targets.
 *
 * Any other host is refused. The PDS would otherwise ask whatever host an OAuth
 * client names.
 */
export const stayLocal = (shortcuts: Shortcuts) => {
  const { fetch } = globalThis
  globalThis.fetch = async (input, init) => {
    const { hostname, origin, pathname, search } = new URL(
      input instanceof Request ? input.url : input,
    )
    // Nothing here redirects these requests, and a redirect would skip this check.
    const redirect = 'error'
    const target = shortcuts[origin]
    if (target !== undefined) {
      const request = new Request(`${target}${pathname}${search}`, new Request(input, init))
      return fetch(request, { redirect })
    }
    if (loopback.has(hostname)) return fetch(input, { ...init, redirect })
    throw new TypeError(`${origin} is not part of the local network`)
  }
}

/** For the app, which `main.ts` starts as a process of its own with this file preloaded. */
export const shortcutsVariable = 'LOCAL_SHORTCUTS'
const inherited = Effect.runSync(
  Config.option(Config.schema(Schema.fromJsonString(Shortcuts), shortcutsVariable)),
)
if (Option.isSome(inherited)) stayLocal(inherited.value)
