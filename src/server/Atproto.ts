import { type Client, XrpcResponseError } from '@atproto/lex'
import { listSpaces, memberspace, type SpaceClient, Spaces } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { createDidResolver } from '@atproto-labs/did-resolver'
import { createSafeFetch } from '@atproto-labs/fetch-node'
import { Context, Effect, Layer, Schema } from 'effect'
import type { Did } from '#domain/Circle'
import { circle as circleSpace } from '#lexicons/de/einzelmensch/circles'
import { Settings } from './Settings.ts'

/**
 * A call to a PDS failed. `code` is the XRPC error name when the server
 * answered, and undefined when it didn't.
 */
export class AtprotoError extends Schema.TaggedError<
  AtprotoError,
  { readonly brand: unique symbol }
>()('AtprotoError', {
  code: Schema.UndefinedOr(Schema.String),
  cause: Schema.Defect(),
}) {}

export type CircleSpace = SpaceClient<typeof circleSpace.main>

/**
 * The one place that turns the Promise-based atproto SDKs into Effects.
 * Interrupting the Effect aborts the request.
 */
export const attempt = <A>(
  run: (signal: AbortSignal) => Promise<A>,
): Effect.Effect<A, AtprotoError> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new AtprotoError({
        code: cause instanceof XrpcResponseError ? cause.error : undefined,
        cause,
      }),
  })

export class Atproto extends Context.Service<
  Atproto,
  {
    /**
     * Opens a private circle as one viewer. The reader asks the space host for
     * a new credential, so open one per request and never share it.
     */
    openSpace(client: Client, uri: string): CircleSpace
    createSpace(client: Client): Effect.Effect<CircleSpace, AtprotoError>
    /** The private circles the viewer owns or has written to. */
    listSpaces(client: Client): Effect.Effect<ReadonlyArray<string>, AtprotoError>
  }
>()('circles-effect/server/Atproto') {
  static readonly layer = Layer.effect(
    Atproto,
    Effect.gen(function* () {
      const { allowPrivateHosts, plcUrl } = yield* Settings
      const safeFetch = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createSafeFetch({
            responseMaxSize: 64 * 1024 * 1024,
            timeout: 30_000,
            ...(allowPrivateHosts && {
              ssrfProtection: false,
              allowCustomPort: true,
              allowHttp: true,
              allowIpHost: true,
              allowPrivateIps: true,
              forbiddenDomainNames: [],
            }),
          }),
        ),
        (fetch) => Effect.promise(() => fetch.destroy()),
      )
      const spaces = new Spaces({
        safeFetch,
        didResolver: createDidResolver({
          plcDirectoryUrl: plcUrl,
          allowHttp: allowPrivateHosts,
          safeFetch,
        }),
      })

      return Atproto.of({
        openSpace: (client, uri) =>
          spaces.openSpace(circleSpace, SpaceRef.parse(uri), { agent: client.agent }),
        createSpace: (client) =>
          attempt((signal) =>
            spaces.createSpace(
              client.agent,
              circleSpace,
              // Spelled out, because this is what makes the circle private.
              { policy: memberspace.policy.$build({ publicRead: false, publicWrite: false }) },
              { signal },
            ),
          ),
        listSpaces: Effect.fn('Atproto.listSpaces')(function* (client) {
          const uris: Array<string> = []
          let cursor: string | undefined
          do {
            const page = yield* attempt((signal) =>
              client.call(
                listSpaces,
                { spaceType: circleSpace.$spaceType, limit: 100, ...(cursor && { cursor }) },
                { signal },
              ),
            )
            uris.push(...page.spaces.map(({ space }) => space))
            cursor = page.cursor
          } while (cursor !== undefined)
          return uris
        }),
      })
    }),
  )
}

/** The space of the private circle `key` would be under `owner`. */
export const spaceUri = (owner: Did, key: string) =>
  new SpaceRef(owner, circleSpace.$spaceType, key).toString()
