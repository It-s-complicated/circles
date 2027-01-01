import { Cause, Effect, Predicate } from 'effect'
import { HttpClientError, HttpMiddleware, HttpRouter, HttpServerError } from 'effect/http'

/**
 * Logs that something failed and what kind of failure it was, not the error
 * itself. Messages, requests and responses can name a private circle, and
 * anyone who reads the logs would learn that it exists.
 */
export const logFailure = (what: string, error: unknown) =>
  Effect.logWarning(`${what}: ${kindOf(error)}`)

/** For what should never happen. Says where in the code it did, too. */
export const logBug = (what: string, cause: Cause.Cause<unknown>) =>
  Effect.logError(
    `${what}: ${Cause.prettyErrors(cause)
      .map((error) => [kindOf(error), ...placesIn(error)].join(' at '))
      .join(', ')}`,
  )

/**
 * Effect UI turns on a log line with the URL for every request to a build
 * unless disabled, and has no config setting for it. This middleware disables
 * that logger for all requests, including ones that no route answers.
 *
 * The same line was the only trace of a request that failed unexpectedly, so
 * those are logged here. The API makes a response of the errors it declares, such
 * as `PdsUnavailable`. For those this has the status, and who made one the reason.
 */
export const RequestLogs = HttpRouter.middleware(
  (httpEffect) =>
    httpEffect.pipe(
      Effect.tap(({ status }) =>
        status < 500 ? Effect.void : Effect.logWarning(`A request was answered with ${status}`),
      ),
      Effect.tapCause((cause) =>
        HttpServerError.causeResponse(cause).pipe(
          Effect.flatMap(([{ status }]) =>
            status < 500 ? Effect.void : logBug('A request failed', cause),
          ),
        ),
      ),
      HttpMiddleware.withLoggerDisabled,
    ),
  { global: true },
)

/** Names and codes, down to the first cause: `AtprotoError < XrpcResponseError InvalidRequest`. */
const kindOf = (error: unknown): string => {
  if (!Predicate.isError(error)) return typeof error
  const get = (name: string) => (Predicate.hasProperty(error, name) ? error[name] : undefined)
  // XRPC errors have a code like `RepoNotFound`, and system errors one like `ECONNREFUSED`.
  const code = [get('error'), get('code')].find(
    (value) => Predicate.isString(value) && /^\w{1,64}$/.test(value),
  )
  // The definition of the XRPC method that was called.
  const method = get('method')
  const nsid = Predicate.hasProperty(method, 'nsid') ? method.nsid : undefined
  // Effect's own errors put what happened in a `reason`, like `StatusCodeError` with its response.
  const reason = get('reason')
  const tag = Predicate.hasProperty(reason, '_tag') ? reason._tag : undefined
  const status = HttpClientError.isHttpClientError(error) ? error.response?.status : undefined
  const kind = [error.name, code, tag, status, nsid]
    .filter((part) => Predicate.isString(part) || Predicate.isNumber(part))
    .join(' ')
  const cause = error.cause === undefined ? '' : ` < ${kindOf(error.cause)}`
  return `${kind}${cause}`
}

/** The last calls in this app's own code: file, line and column. */
const placesIn = (error: Error) =>
  (error.stack ?? '')
    .split('\n')
    .filter((line) => !line.includes('node_modules'))
    .flatMap((line) => /^\s+at .*?([\w.-]+\.[jt]s:\d+:\d+)\)?$/.exec(line)?.[1] ?? [])
    .slice(0, 3)
