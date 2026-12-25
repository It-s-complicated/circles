import { Context, Effect, Layer, Logger, Option } from 'effect'
import { SecureRandom } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { HttpClient, HttpClientRequest, HttpRouter, HttpServerResponse } from 'effect/http'
import { Query, Router } from 'effect/ui'
import { HtmlServer } from 'effect/ui/html'
import { document } from 'virtual:effect/ui/document'
import { App } from '../App.ts'
import { AppRoute } from '../routes.ts'
import { logBug } from './Logs.ts'
import { Sessions } from './Sessions.ts'
import { followedPdses, Settings } from './Settings.ts'

/**
 * Effect UI tells screen readers about a new page in an element that it hides
 * with a `style` attribute. This allows that one style and no other. The
 * browser tests fail when an update of Effect changes it.
 */
const announcerStyle = "'unsafe-hashes' 'sha256-gzr7iuo+1OKHKARuhRbRXVsm9Vo1sd5L4gOzCBRZhNU='"

/** The components in a path like `/App/Comments[at://…]/VoteControl[at://…]`. */
const namesIn = (path: string) => path.replaceAll(/\[.*?\](?=\/|$)/g, '')

/**
 * Renders the app for one request.
 *
 * `HtmlServerHttp.layerHttp` shares its services between requests, so it can't
 * carry who is asking. Here every request gets its own HTTP client, which sends
 * that request's session cookie to this app's API and nothing else. So a page
 * can only contain what the API gives this viewer.
 */
export const Pages = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const http = yield* HttpClient.HttpClient
    const { cookieName } = yield* Sessions
    const { randomBytes } = yield* SecureRandom.SecureRandom
    const { internalUrl, publicUrl } = yield* Settings
    const pdsUrls = [...(yield* followedPdses).keys()].join(' ')
    const publicHost = new URL(publicUrl).host

    yield* router.add('GET', '*', (request) =>
      Effect.gen(function* () {
        // Sign-in only works on the app's own origin: the PDS sends people back
        // there, and `localhost` and `127.0.0.1` don't share cookies.
        if (request.headers['host'] !== publicHost) {
          return HttpServerResponse.redirect(new URL(request.url, publicUrl), { status: 302 })
        }
        const resolved = AppRoute.resolve(request.url)
        if (Option.isNone(resolved)) return HttpServerResponse.text('Not found', { status: 404 })
        const { invalid, redirected, route } = resolved.value
        if (redirected || invalid.length > 0) {
          return HttpServerResponse.redirect(AppRoute.print(route), { status: 302 })
        }

        const cookie = request.cookies[cookieName]
        const client = http.pipe(
          HttpClient.mapRequest((outgoing) =>
            HttpClientRequest.prependUrl(outgoing, internalUrl).pipe(
              cookie === undefined
                ? (same) => same
                : HttpClientRequest.setHeader('cookie', `${cookieName}=${cookie}`),
            ),
          ),
        )
        const router = yield* Layer.build(Router.static({ routes: AppRoute, url: request.url }))
        const nonce = Base64Url.encode(yield* randomBytes(16))
        const problems: Array<string> = []
        const rendered = yield* HtmlServer.renderToHtml(App, Router.props(AppRoute), {
          // Long enough for a private circle that has to be synced first, and for a
          // space host that doesn't answer.
          budget: '8 seconds',
          nonce,
        }).pipe(
          Effect.provideContext(Context.add(router, HttpClient.HttpClient, client)),
          // What Effect UI logs has the keys of components in it, which are the
          // addresses of what they show. This logs the same without them.
          Effect.provideService(Logger.CurrentLoggers, new Set()),
          Effect.provideService(Query.Problems, ({ _tag }) => problems.push(_tag)),
        )
        yield* Effect.forEach(
          rendered.failures,
          (failure) => logBug(`${namesIn(failure.path)} failed in ${failure.in}`, failure.cause),
          { concurrency: 1, discard: true },
        )
        if (problems.length > 0) yield* Effect.logWarning('Problems with a page', problems)
        return HttpServerResponse.text(document(rendered), {
          status: rendered.model?.isMissing === true ? 404 : 200,
          contentType: 'text/html',
          headers: {
            'content-security-policy': [
              "default-src 'none'",
              `script-src 'self' 'nonce-${nonce}'`,
              // Vite's dev server adds styles from scripts.
              `style-src 'self' ${import.meta.env.DEV ? "'unsafe-inline'" : announcerStyle}`,
              "font-src 'self' data:",
              "img-src 'self' data:",
              `connect-src 'self' ${import.meta.env.DEV ? 'ws:' : ''}`,
              // Signing in is a form that ends up on someone's PDS.
              `form-action 'self' ${pdsUrls}`,
              ...(import.meta.env.DEV ? ['worker-src blob:'] : []),
              "base-uri 'none'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        })
      }),
    )
  }),
)
