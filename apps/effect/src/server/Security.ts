import { Effect } from 'effect'
import { HttpEffect, HttpRouter, HttpServerResponse } from 'effect/http'

/**
 * Headers for every response. `no-store` matters most: what one person may read
 * must not be kept for the next one, on the way or in the browser.
 */
export const SecurityHeaders = HttpRouter.middleware(
  (httpEffect) =>
    // On the way out, so the answers the router and the API make themselves,
    // such as for a malformed query, get them too.
    HttpEffect.appendPreResponseHandler((_request, response) =>
      Effect.succeed(
        HttpServerResponse.setHeaders(response, {
          'cache-control': 'private, no-store',
          'referrer-policy': 'same-origin',
          'x-content-type-options': 'nosniff',
        }),
      ),
    ).pipe(Effect.andThen(httpEffect)),
  { global: true },
)
