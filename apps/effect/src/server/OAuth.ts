import { Client } from '@atproto/lex'
import {
  isExpectedSessionError,
  type NodeSavedSession,
  type NodeSavedState,
  NodeOAuthClient,
  type OAuthClientMetadataInput,
  requestLocalLock,
} from '@atproto/oauth-client-node'
import { buildAtprotoLoopbackClientMetadata } from '@atproto/oauth-types'
import { Clock, Context, Duration, Effect, Layer, Option, Schema } from 'effect'
import { SecureRandom } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Did, SignInRequired } from '#domain/Circle'
import { circle } from '#lexicons/de/einzelmensch/circles'
import { Agents } from './Agents.ts'
import { makeFetch } from './Atproto.ts'
import { logFailure } from './Logs.ts'
import { collections } from './Records.ts'
import { Sessions } from './Sessions.ts'
import { followedPdses, Settings } from './Settings.ts'

/** Sign-in failed at the PDS, or the callback wasn't meant for this browser. */
export class SignInFailed extends Schema.TaggedError<
  SignInFailed,
  { readonly brand: unique symbol }
>()('SignInFailed', {
  /** Why this app refused. Without it, the PDS or the connection to it is in `cause`. */
  code: Schema.optionalKey(
    Schema.Literals(['OtherBrowser', 'OtherPds', 'OtherSite', 'NoSuchName']),
  ),
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

/**
 * What the app asks for: the garden.msg collections in the public repo, private
 * circles of anyone the user is a member of, and managing their own.
 */
const scope = [
  'atproto',
  ...collections.map((collection) => `repo:${collection}`),
  `space:${circle.$spaceType}?authority=*`,
  `space:${circle.$spaceType}?manage=create&manage=update`,
].join(' ')

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** A JSON column the OAuth client wrote and reads back. Its shape is the client's own business. */
const Saved = <A>() =>
  Schema.Struct({
    value: Schema.fromJsonString(Schema.declare((_value: unknown): _value is A => true)),
  })

const stateLifetime = Duration.toMillis('1 hour')

export class OAuth extends Context.Service<
  OAuth,
  {
    readonly metadata: OAuthClientMetadataInput
    /**
     * The page of the PDS to send the browser to, and a secret for its cookie.
     * Without an account the PDS shows its form for a new account.
     */
    start(did: Did | null): Effect.Effect<{ url: URL; browser: string }, SignInFailed>
    /** Fails unless `browser` is the secret from `start`, so nobody can be signed in by a link. */
    finish(params: URLSearchParams, browser: string | undefined): Effect.Effect<Did, SignInFailed>
    revoke(did: Did): Effect.Effect<void>
  }
>()('circles-effect/server/OAuth') {
  /** Provides `Agents` too: the sessions it restores are the ones made here. */
  static readonly layer = Layer.effectContext(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sessions = yield* Sessions
      const { randomBytes } = yield* SecureRandom.SecureRandom
      const { pds, plcUrl, publicUrl } = yield* Settings
      const pdses = yield* followedPdses
      const safeFetch = yield* makeFetch
      const services = yield* Effect.context<never>()
      const run = Effect.runPromiseWith(services)

      const redirectUri = `${publicUrl}/oauth/callback` as `https://${string}`
      // A loopback app can't serve metadata to a PDS, so OAuth has a fixed
      // client for it. Everything else names the document this app serves.
      const metadata: OAuthClientMetadataInput = publicUrl.startsWith('https:')
        ? {
            client_id: `${publicUrl}/oauth-client-metadata.json`,
            client_name: 'Circles',
            client_uri: publicUrl as `https://${string}`,
            redirect_uris: [redirectUri],
            scope,
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            application_type: 'web',
            token_endpoint_auth_method: 'none',
            dpop_bound_access_tokens: true,
          }
        : buildAtprotoLoopbackClientMetadata({ redirect_uris: [redirectUri], scope })

      const findState = SqlSchema.findOneOption({
        Request: Schema.Struct({ key: Schema.String, now: Schema.Int }),
        Result: Saved<NodeSavedState>(),
        execute: ({ key, now }) =>
          sql`SELECT value FROM oauth_state WHERE key = ${key} AND expires_at > ${now}`,
      })
      const getState = Effect.fnUntraced(function* (key: string) {
        const now = yield* Clock.currentTimeMillis
        const row = yield* findState({ key, now })
        return Option.getOrUndefined(row)?.value
      })
      const setState = Effect.fnUntraced(function* (key: string, state: NodeSavedState) {
        const now = yield* Clock.currentTimeMillis
        const value = yield* encodeJson(state)
        yield* sql`DELETE FROM oauth_state WHERE expires_at <= ${now}`
        yield* sql`INSERT INTO oauth_state
          ${sql.insert({ key, value, expires_at: now + stateLifetime })}`
      })
      const findSession = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Saved<NodeSavedSession>(),
        execute: (did) => sql`SELECT value FROM oauth_session WHERE did = ${did}`,
      })
      const getSession = (did: string) =>
        findSession(did).pipe(Effect.map((row) => Option.getOrUndefined(row)?.value))
      const setSession = Effect.fnUntraced(function* (did: string, session: NodeSavedSession) {
        const value = yield* encodeJson(session)
        yield* sql`INSERT INTO oauth_session ${sql.insert({ did, value })}
          ON CONFLICT (did) DO UPDATE SET value = excluded.value`
      })

      const client = yield* Effect.acquireDisposable(
        Effect.sync(
          () =>
            new NodeOAuthClient({
              clientMetadata: metadata,
              handleResolver: pds.url,
              plcDirectoryUrl: plcUrl,
              requestLock: requestLocalLock,
              allowHttp: pds.url.startsWith('http:'),
              safeFetch,
              stateStore: {
                get: (key) => run(getState(key)),
                set: (key, state) => run(setState(key, state)),
                del: (key) => run(sql`DELETE FROM oauth_state WHERE key = ${key}`).then(() => {}),
              },
              sessionStore: {
                get: (did) => run(getSession(did)),
                set: (did, session) => run(setSession(did, session)),
                del: (did) => run(sql`DELETE FROM oauth_session WHERE did = ${did}`).then(() => {}),
              },
            }),
        ),
      )

      const attempt = <A>(run: (signal: AbortSignal) => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (cause) => new SignInFailed({ cause }) })

      return Context.empty().pipe(
        Context.add(
          OAuth,
          OAuth.of({
            metadata,
            start: Effect.fn('OAuth.start')(function* (did) {
              const browser = Base64Url.encode(yield* randomBytes(24))
              const url = yield* attempt((signal) =>
                did === null
                  ? // https://openid.net/specs/openid-connect-prompt-create-1_0.html
                    client.authorize(pds.url, { signal, state: browser, prompt: 'create' })
                  : client.authorize(did, { signal, state: browser }),
              )
              return { url, browser }
            }),
            finish: Effect.fn('OAuth.finish')(function* (params, browser) {
              const { session, state } = yield* attempt(() => client.callback(params))
              if (state === null || state !== browser) {
                return yield* new SignInFailed({ code: 'OtherBrowser' })
              }
              // An account on a PDS that isn't followed would write things that
              // never show up.
              const { aud } = yield* attempt(() => session.getTokenInfo())
              if (!pdses.has(new URL(aud).origin)) {
                yield* attempt(() => client.revoke(session.did)).pipe(Effect.ignore)
                return yield* new SignInFailed({ code: 'OtherPds' })
              }
              return session.did
            }),
            revoke: Effect.fn('OAuth.revoke')((did) =>
              attempt(() => client.revoke(did)).pipe(Effect.ignore),
            ),
          }),
        ),
        Context.add(
          Agents,
          Agents.of({
            client: Effect.fn('Agents.client')((did) =>
              attempt(() => client.restore(did)).pipe(
                Effect.map((session) => new Client(session)),
                Effect.catch((error) =>
                  // The PDS said the session is over, as opposed to not answering.
                  (isExpectedSessionError(error.cause)
                    ? sessions.endAll(did)
                    : logFailure('Could not restore a session', error)
                  ).pipe(Effect.andThen(new SignInRequired())),
                ),
              ),
            ),
          }),
        ),
      )
    }),
  )
}
