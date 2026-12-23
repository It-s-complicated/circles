import { Effect } from 'effect'
import { HttpRouter, HttpServerResponse } from 'effect/http'

/**
 * Headers for every response. `no-store` matters most: what one person may read
 * must not be kept for the next one, on the way or in the browser.
 */
export const SecurityHeaders = HttpRouter.middleware(
  (httpEffect) =>
    Effect.map(
      httpEffect,
      HttpServerResponse.setHeaders({
        'cache-control': 'private, no-store',
        'referrer-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
      }),
    ),
  { global: true },
)
