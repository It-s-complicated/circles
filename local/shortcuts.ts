import { Config, Effect, Option, Schema } from 'effect'

const Shortcuts = Schema.Record(Schema.String, Schema.String)
type Shortcuts = typeof Shortcuts.Type

/**
 * Answers requests to the public names of the app and the PDS on this machine.
 *
 * Over HTTPS the two find each other by the names browsers use, as OAuth and DID
 * documents ask for. Those names lead to a proxy that only lets people's devices
 * in, or don't resolve here at all. The keys are origins, the values where that
 * server really listens.
 */
export const takeShortcuts = (shortcuts: Shortcuts) => {
  const { fetch } = globalThis
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init)
    const { origin, pathname, search } = new URL(request.url)
    const target = shortcuts[origin]
    return fetch(
      target === undefined ? request : new Request(`${target}${pathname}${search}`, request),
    )
  }
}

/** For the app, which `main.ts` starts as a process of its own with this file preloaded. */
export const shortcutsVariable = 'LOCAL_SHORTCUTS'
const inherited = Effect.runSync(
  Config.option(Config.schema(Schema.fromJsonString(Shortcuts), shortcutsVariable)),
)
if (Option.isSome(inherited)) takeShortcuts(inherited.value)
