import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { Effect, Layer, Schema } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { AppRoute } from '#routes'
import type { Did } from '#domain/Circle'
import { devPassword, handleOf, people, peopleElsewhere } from '@circles/network/world'
import { Agents } from './Agents.ts'
import { Identities } from './Identities.ts'
import { SignInFailed } from './OAuth.ts'
import { Sessions } from './Sessions.ts'
import { Settings } from './Settings.ts'
import { formIsFrom } from './SignInRoutes.ts'

/**
 * One-click sign-in as a seeded person, for `pnpm dev` only.
 *
 * `entry.server.ts` imports this file behind `import.meta.env.QUICK_SWITCH`,
 * so a build doesn't contain it. `tests/build.test.ts` checks that.
 */
declare global {
  var quickSwitchClients: Map<Did, Client> | undefined
}
// Global, so an edit that reloads this module doesn't sign anyone out.
const clients = (globalThis.quickSwitchClients ??= new Map<Did, Client>())

/** People who switched act with that session, and everyone else with OAuth. */
export const DevAgents = Layer.effect(
  Agents,
  Agents.pipe(
    Effect.map((oauth) =>
      Agents.of({
        client: (did) => {
          const client = clients.get(did)
          return client === undefined ? oauth.client(did) : Effect.succeed(client)
        },
      }),
    ),
  ),
)

const PersonForm = Schema.Struct({
  handle: Schema.Literals([...people, ...peopleElsewhere].map(({ name }) => handleOf(name))),
})

export const DevSignInRoutes = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const sessions = yield* Sessions
    const identities = yield* Identities
    const { publicUrl } = yield* Settings
    yield* router.add(
      'POST',
      '/dev/sign-in',
      Effect.gen(function* () {
        yield* formIsFrom(publicUrl)
        const { handle } = yield* HttpServerRequest.schemaBodyUrlParams(PersonForm)
        const did = yield* identities.findNow(handle).pipe(Effect.flatMap(Effect.fromOption))
        const pds = yield* identities.home(did).pipe(Effect.flatMap(Effect.fromOption))
        const session = yield* Effect.tryPromise({
          try: () =>
            PasswordSession.login({
              service: pds.internalUrl,
              identifier: handle,
              password: devPassword,
            }),
          catch: (cause) => new SignInFailed({ cause }),
        })
        clients.set(session.did, new Client(session))
        yield* identities.remember([session.did])
        const home = HttpServerResponse.redirect(AppRoute.Home.href(), { status: 303 })
        return yield* sessions.start(session.did, home)
      }).pipe(Effect.orDie),
    )
  }),
)
