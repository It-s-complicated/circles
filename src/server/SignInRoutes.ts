import { Effect, Option, Schema } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { AppRoute } from '#routes'
import type { Did } from '#domain/Circle'
import { Identities } from './Identities.ts'
import { OAuth, SignInFailed } from './OAuth.ts'
import { Sessions } from './Sessions.ts'
import { Settings } from './Settings.ts'

const HandleForm = Schema.Struct({ handle: Schema.Trim })

/** Another site must not be able to sign anyone in or out. */
export const formIsFrom = (origin: string) =>
  HttpServerRequest.HttpServerRequest.pipe(
    Effect.flatMap(({ headers }) =>
      headers['origin'] === origin
        ? Effect.void
        : Effect.fail(new SignInFailed({ cause: 'The form was on another site' })),
    ),
  )

/**
 * Plain form posts and redirects around the PDS's own sign-in and sign-up
 * pages. The browser leaves the page each time, so nothing of one account is
 * still in memory for the next.
 */
export const SignInRoutes = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const oauth = yield* OAuth
    const sessions = yield* Sessions
    const identities = yield* Identities
    const { publicUrl } = yield* Settings
    const secure = publicUrl.startsWith('https:')
    const browserCookie = `${secure ? '__Host-' : ''}circles-effect-sign-in`

    const home = HttpServerResponse.redirect(AppRoute.Home.href(), { status: 303 })
    const failed = HttpServerResponse.redirect(AppRoute.SignIn.href({ search: { failed: '1' } }), {
      status: 303,
    })
    const orFailed = Effect.catch((error: unknown) =>
      Effect.logInfo('A sign-in failed', error).pipe(Effect.as(failed)),
    )
    const fromHere = formIsFrom(publicUrl)

    const start = Effect.fnUntraced(function* (did: Did | null) {
      const { browser, url } = yield* oauth.start(did)
      return yield* HttpServerResponse.redirect(url, { status: 303 }).pipe(
        HttpServerResponse.setCookie(browserCookie, browser, {
          httpOnly: true,
          maxAge: '1 hour',
          path: '/',
          // The way back from the PDS is a link, which Lax lets through.
          sameSite: 'lax',
          secure,
        }),
      )
    })

    yield* router.addAll([
      HttpRouter.route(
        'GET',
        '/oauth-client-metadata.json',
        HttpServerResponse.json(oauth.metadata),
      ),
      HttpRouter.route(
        'POST',
        '/oauth/sign-in',
        Effect.gen(function* () {
          yield* fromHere
          const { handle } = yield* HttpServerRequest.schemaBodyUrlParams(HandleForm)
          const did = yield* identities.findLocal(handle.replace(/^@/, ''))
          if (Option.isNone(did)) {
            return yield* new SignInFailed({ cause: 'No account here has that name' })
          }
          return yield* start(did.value)
        }).pipe(orFailed),
      ),
      HttpRouter.route(
        'POST',
        '/oauth/sign-up',
        fromHere.pipe(Effect.andThen(start(null)), orFailed),
      ),
      HttpRouter.route(
        'GET',
        '/oauth/callback',
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const params = new URL(request.url, publicUrl).searchParams
          const did = yield* oauth.finish(params, request.cookies[browserCookie])
          yield* identities.remember([did])
          return yield* sessions
            .start(did, home)
            .pipe(
              Effect.flatMap(HttpServerResponse.expireCookie(browserCookie, { path: '/', secure })),
            )
        }).pipe(orFailed),
      ),
      HttpRouter.route(
        'POST',
        '/oauth/sign-out',
        fromHere.pipe(Effect.andThen(sessions.end), Effect.as(home), orFailed),
      ),
    ])
  }),
)
