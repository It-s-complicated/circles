import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { Effect, Layer, Schema } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { AppRoute } from '#routes'
import type { Did } from '#domain/Circle'
import { devPassword } from '../../local/seed/world.ts'
import { Agents } from './Agents.ts'
import { Identities } from './Identities.ts'
import { SignInFailed } from './OAuth.ts'
import { Sessions } from './Sessions.ts'
import { Settings } from './Settings.ts'

/**
 * One-click sign-in as a seeded person, for `pnpm dev` only.
 *
 * `entry.server.ts` imports this file behind `import.meta.env.QUICK_SWITCH`,
 * so a build doesn't contain it. `tests/build.test.ts` checks that.
 */
const clients = new Map<Did, Client>()

const signIn = Effect.fnUntraced(function* (service: string, identifier: string) {
  const session = yield* Effect.tryPromise({
    try: () => PasswordSession.login({ service, identifier, password: devPassword }),
    catch: (cause) => new SignInFailed({ cause }),
  })
  const client = new Client(session)
  clients.set(session.did, client)
  return { client, did: session.did }
})

/**
 * People who switched act with that session, and everyone else with OAuth.
 * Editing server code clears `clients`, so a seeded person is signed in again.
 */
export const DevAgents = Layer.effect(
  Agents,
  Effect.gen(function* () {
    const oauth = yield* Agents
    const { pdsUrl } = yield* Settings
    return Agents.of({
      client: (did) => {
        const client = clients.get(did)
        if (client !== undefined) return Effect.succeed(client)
        return oauth
          .client(did)
          .pipe(
            Effect.catchTag('SignInRequired', (error) =>
              signIn(pdsUrl, did).pipe(
                Effect.mapBoth({ onSuccess: ({ client }) => client, onFailure: () => error }),
              ),
            ),
          )
      },
    })
  }),
)

export const DevSignInRoutes = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const sessions = yield* Sessions
    const identities = yield* Identities
    const { pdsUrl } = yield* Settings
    yield* router.add(
      'POST',
      '/dev/sign-in',
      Effect.gen(function* () {
        const { handle } = yield* HttpServerRequest.schemaBodyUrlParams(
          Schema.Struct({ handle: Schema.String }),
        )
        const { did } = yield* signIn(pdsUrl, handle)
        yield* identities.remember([did])
        const home = HttpServerResponse.redirect(AppRoute.Home.href(), { status: 303 })
        return yield* sessions.start(did, home)
      }).pipe(Effect.orDie),
    )
  }),
)
