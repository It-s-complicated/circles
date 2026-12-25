import { type Client, XrpcResponseError } from '@atproto/lex'
import {
  listSpaces,
  memberspace,
  type NotifyRegistration,
  type SpaceClient,
  Spaces,
} from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { createDidResolver } from '@atproto-labs/did-resolver'
import { createSafeFetch } from '@atproto-labs/fetch-node'
import { Context, Effect, Layer, Schema } from 'effect'
import type { Did } from '#domain/Circle'
import { circle as circleSpace } from '#lexicons/de/einzelmensch/circles'
import { followedPdses, Settings } from './Settings.ts'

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

/**
 * `fetch` for the atproto SDKs, which ask whatever host a DID document names.
 * Only the PDSes this app follows and the PLC directory are let through. That
 * includes redirects.
 */
export const makeFetch = Effect.gen(function* () {
  const { plcUrl } = yield* Settings
  const allowed = new Set([plcUrl, ...(yield* followedPdses).keys()])
  return yield* Effect.acquireRelease(
    Effect.sync(() =>
      createSafeFetch({
        checkUrl: ({ origin }) => (allowed.has(origin) ? undefined : 'Not a service of this app'),
        // The configured hosts may be on this machine.
        ssrfProtection: false,
        forbiddenDomainNames: [],
        responseMaxSize: 64 * 1024 * 1024,
        timeout: 30_000,
      }),
    ),
    (fetch) => Effect.promise(() => fetch.destroy()),
  )
})

export class Atproto extends Context.Service<
  Atproto,
  {
    /**
     * Opens a private circle as one viewer. The reader asks the space host for
     * a new credential, so open one per request and never share it. With a
     * `registration`, it's also asked to tell this app about changes.
     */
    openSpace(
      client: Client,
      uri: string,
      registration?: () => NotifyRegistration | undefined,
    ): CircleSpace
    createSpace(client: Client): Effect.Effect<CircleSpace, AtprotoError>
    /** The private circles the viewer owns or has written to. */
    listSpaces(client: Client): Effect.Effect<ReadonlyArray<string>, AtprotoError>
  }
>()('circles-effect/server/Atproto') {
  static readonly layer = Layer.effect(
    Atproto,
    Effect.gen(function* () {
      const { plcUrl } = yield* Settings
      const safeFetch = yield* makeFetch
      const spaces = new Spaces({
        safeFetch,
        didResolver: createDidResolver({
          plcDirectoryUrl: plcUrl,
          allowHttp: true,
          safeFetch,
        }),
      })

      return Atproto.of({
        openSpace: (client, uri, registration) =>
          spaces.openSpace(circleSpace, SpaceRef.parse(uri), {
            agent: client.agent,
            ...(registration && {
              notifyRegistrationProvider: () => Promise.resolve(registration()),
            }),
          }),
        createSpace: (client) =>
          attempt((signal) =>
            spaces.createSpace(
              client.agent,
              circleSpace,
              {
                policy: memberspace.policy.$build({
                  // Spelled out, because this is what makes the circle private.
                  publicRead: false,
                  publicWrite: false,
                  // Members can see each other, and the PDS says so when the list changes.
                  publishMembers: true,
                }),
              },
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
