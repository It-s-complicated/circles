import type { Client } from '@atproto/lex'
import { asStringFormat } from '@atproto/lex'
import type { NotifyRegistration, SpaceCredentialProviderOptions } from '@atproto/lex-space'
import { Clock, Context, Duration, Effect, Layer, Option, Schema } from 'effect'
import { Mac } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { SqlClient, SqlSchema } from 'effect/sql'
import type { Did } from '#domain/Circle'
import { attempt, Atproto, AtprotoError, type CircleSpace } from './Atproto.ts'
import { Settings } from './Settings.ts'

/**
 * How long a yes counts without asking again, at most. A registration lasts for
 * ten minutes, and this one starts counting before the host does.
 */
const trust = Duration.toMillis('9 minutes')

/**
 * How long to wait for a space host. One that can't reach this server gets asked
 * twice, and a page has to be able to wait for both.
 */
const patience = '3 seconds'

interface Watch {
  /** When the registration at the space host runs out. */
  until: number
  registeredBy: Did | null
  /** The newest revision that the space host spoke of. */
  newest: string
  /** What this app changed in the space, and how much of it the last answer came after. */
  writes: number
  writesSeen: number
  /** After the host couldn't reach this server, when to try that again. */
  retryAt: number
}

const Update = Schema.Struct({
  $type: Schema.String,
  spaceRev: Schema.optionalKey(Schema.String),
})
type Update = typeof Update.Type

/** Asks the space host for access, and gives the space's revision if it says yes. */
type Authorize = (
  options?: Pick<SpaceCredentialProviderOptions, 'renew'>,
) => Effect.Effect<string | undefined, AtprotoError>

/**
 * Space hosts tell this app when a private circle changes. As long as one does
 * and nothing changed, the copy of its member list in the index says who may
 * read it. Only kept in memory: after a restart, everything gets asked again.
 */
export class SpaceUpdates extends Context.Service<
  SpaceUpdates,
  {
    /** Whether the index is up to date with a space, and lists `did` as a reader. */
    isReader(uri: string, did: Did): Effect.Effect<boolean>
    /**
     * Opens a space as one viewer. Asking for access also asks to be told about
     * changes, unless someone else's visit already did.
     */
    open(
      client: Client,
      uri: string,
    ): { readonly space: CircleSpace; readonly authorize: Authorize }
    /** Notes that `did` just got a yes with their own session. */
    letIn(did: Did): Effect.Effect<void>
    /** Makes the next request ask, once this app wrote to a space or changed its members. */
    wrote(uri: string): Effect.Effect<void>
    /** Whether a call has the token that this app gave the host of that space. */
    isOurs(call: { readonly space: string; readonly token: string }): Effect.Effect<boolean>
    /**
     * Something changed. Copies nothing, as that takes someone who may read it.
     * The next one who asks brings it.
     */
    receive(uri: string, update: Update): Effect.Effect<void>
  }
>()('circles-effect/server/SpaceUpdates') {
  static readonly layer = Layer.effect(
    SpaceUpdates,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const atproto = yield* Atproto
      const mac = yield* Mac.Mac
      const secret = yield* mac.generateKey(Mac.hmacSha256).pipe(Effect.orDie)
      const { publicUrl } = yield* Settings
      // A PDS only calls hosts that have a name.
      const endpoint = asStringFormat(publicUrl.replace('//127.0.0.1', '//localhost'), 'uri')

      const watches = new Map<string, Watch>()
      const watchOf = (uri: string) => {
        const known = watches.get(uri)
        if (known !== undefined) return known
        const watch = {
          until: 0,
          registeredBy: null,
          newest: '',
          writes: 0,
          writesSeen: 0,
          retryAt: 0,
        }
        watches.set(uri, watch)
        return watch
      }
      /**
       * When each account last got a yes with its own session. Someone who signed
       * this app out at their PDS doesn't get one, however often others visit.
       */
      const letIn = new Map<Did, number>()

      let sweptAt = 0
      /** Frees what has run out, now and then. It has no say any more either way. */
      const sweep = (now: number) => {
        if (sweptAt + trust > now) return
        sweptAt = now
        for (const [did, at] of letIn) if (at + trust <= now) letIn.delete(did)
        for (const [uri, { retryAt, until }] of watches) {
          if (Math.max(until, retryAt) <= now) watches.delete(uri)
        }
      }

      const findReader = SqlSchema.findOneOption({
        Request: Schema.Struct({ uri: Schema.String, did: Schema.String, newest: Schema.String }),
        Result: Schema.Struct({ uri: Schema.String }),
        execute: ({ did, newest, uri }) => sql`
          SELECT s.uri FROM space s WHERE s.uri = ${uri} AND s.rev >= ${newest} AND (
            s.owner = ${did} OR EXISTS (
              SELECT 1 FROM member m WHERE m.space = s.uri AND m.did = ${did}
            )
          )`,
      })

      const encoder = new TextEncoder()
      /**
       * Proves that a call comes from the host that got it. One per account: a
       * host drops the registration of someone it refuses, which must not be
       * anyone else's.
       */
      const tokenFor = (uri: string, did: string) =>
        mac.sign(secret, encoder.encode(`${did} ${uri}`)).pipe(
          Effect.map((proof) => `${did} ${Base64Url.encode(proof)}`),
          Effect.orDie,
        )

      const authorizeAs =
        (
          did: Did,
          space: CircleSpace,
          register: (registration: NotifyRegistration | undefined) => void,
        ): Authorize =>
        (options) =>
          Effect.gen(function* () {
            const askedAt = yield* Clock.currentTimeMillis
            sweep(askedAt)
            const watch = watchOf(space.uri)
            const { retryAt, until, writes } = watch
            const ask = (registration?: NotifyRegistration) =>
              Effect.suspend(() => {
                register(registration)
                return attempt((signal) => space.authorize({ ...options, signal }))
              }).pipe(
                Effect.timeout(patience),
                Effect.catchTag('TimeoutError', (cause) =>
                  Effect.fail(new AtprotoError({ code: undefined, cause })),
                ),
              )
            const token = yield* tokenFor(space.uri, did)
            const credential =
              Math.max(until, retryAt) > askedAt
                ? yield* ask()
                : yield* ask({ endpoint, token }).pipe(
                    Effect.tap(({ renewAt }) =>
                      Effect.sync(() => {
                        watch.until = Math.min(renewAt * 1000, askedAt + trust)
                        watch.registeredBy = did
                      }),
                    ),
                    Effect.catch((error) => {
                      const isRefusal =
                        error.code !== undefined && error.code !== 'RegistrationNotConfirmed'
                      if (isRefusal) return Effect.fail(error)
                      watch.retryAt = askedAt + trust
                      return ask()
                    }),
                  )
            const { spaceRev } = credential
            if (spaceRev !== undefined && spaceRev > watch.newest) watch.newest = spaceRev
            watch.writesSeen = Math.max(watch.writesSeen, writes)
            return spaceRev
          }).pipe(
            Effect.tapError(({ code }) =>
              Effect.sync(() => {
                if (code === undefined) return
                // With a refusal, the host also drops the registration of whoever asked.
                const by = watches.get(space.uri)?.registeredBy ?? null
                if (by === null || by === did || code !== 'SpaceNotFound') watches.delete(space.uri)
              }),
            ),
          )

      return SpaceUpdates.of({
        isReader: Effect.fn('SpaceUpdates.isReader')(function* (uri, did) {
          const watch = watches.get(uri)
          const now = yield* Clock.currentTimeMillis
          if (watch === undefined || watch.until <= now) return false
          if (watch.writesSeen !== watch.writes) return false
          if ((letIn.get(did) ?? 0) + trust <= now) return false
          const found = yield* findReader({ uri, did, newest: watch.newest }).pipe(Effect.orDie)
          return Option.isSome(found)
        }),
        open: (client, uri) => {
          let current: NotifyRegistration | undefined
          const space = atproto.openSpace(client, uri, () => current)
          const authorize = authorizeAs(client.assertDid, space, (registration) => {
            current = registration
          })
          return { space, authorize }
        },
        letIn: (did) => Clock.currentTimeMillis.pipe(Effect.map((now) => void letIn.set(did, now))),
        wrote: (uri) =>
          Effect.sync(() => {
            watchOf(uri).writes++
          }),
        isOurs: Effect.fn('SpaceUpdates.isOurs')(function* ({ space, token }) {
          const expected = yield* tokenFor(space, token.split(' ')[0] ?? '')
          return Mac.timingSafeEqual(encoder.encode(expected), encoder.encode(token))
        }),
        receive: (uri, { $type, spaceRev }) =>
          Effect.sync(() => {
            if (!$type.startsWith('com.atproto.space.defs#repo') || spaceRev === undefined) {
              // It was deleted, or the registration ran out.
              watches.delete(uri)
              return
            }
            const watch = watches.get(uri)
            if (watch !== undefined && spaceRev > watch.newest) watch.newest = spaceRev
          }),
      })
    }),
  ).pipe(Layer.provide(Mac.layerWebCrypto))
}

const Confirmation = Schema.Struct({
  space: Schema.String,
  token: Schema.String,
  challenge: Schema.String,
})
const Notification = Schema.Struct({ space: Schema.String, token: Schema.String, update: Update })

/** What a space host calls: "did you ask to be told?", and then the news. */
export const SpaceUpdateRoutes = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const updates = yield* SpaceUpdates
    // The same for everything that doesn't fit, so that nobody can try out addresses.
    const refusal = HttpServerResponse.jsonUnsafe({ error: 'InvalidRequest' }, { status: 400 })
    const checked = <A extends { readonly space: string; readonly token: string }>(body: A) =>
      updates
        .isOurs(body)
        .pipe(Effect.flatMap((isOurs) => (isOurs ? Effect.succeed(body) : Effect.fail('refused'))))

    yield* router.addAll([
      HttpRouter.route(
        'POST',
        '/xrpc/com.atproto.space.confirmRegistration',
        HttpServerRequest.schemaBodyJson(Confirmation).pipe(
          Effect.flatMap(checked),
          Effect.flatMap(({ challenge }) => HttpServerResponse.json({ challenge })),
          Effect.orElseSucceed(() => refusal),
        ),
      ),
      HttpRouter.route(
        'POST',
        '/xrpc/com.atproto.space.notifySpaceUpdate',
        HttpServerRequest.schemaBodyJson(Notification).pipe(
          Effect.flatMap(checked),
          Effect.tap(({ space, update }) => updates.receive(space, update)),
          // Refusing this notice ends the registration for good.
          Effect.filterOrFail(({ update }) => !update.$type.endsWith('#registrationExpired')),
          Effect.andThen(HttpServerResponse.json({})),
          Effect.orElseSucceed(() => refusal),
        ),
      ),
    ])
  }),
)
