import { getPds, IdResolver } from '@atproto/identity'
import { isValidHandle } from '@atproto/syntax'
import { Array, Context, Effect, Layer, Option, Predicate, Schema } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Actor, Did } from '#domain/Circle'
import { attempt, AtprotoError } from './Atproto.ts'
import { followedPdses, type Pds, Settings } from './Settings.ts'

const isDid = Schema.is(Did)

/** Turns handles into DIDs and back, remembering them in `actor`. */
export class Identities extends Context.Service<
  Identities,
  {
    /**
     * The account a handle or DID names, if it lives on a PDS that this app
     * follows. A handle's answer may be old. Names come from anyone, so this asks
     * the app's own PDS and the PLC directory, and never a host the name leads to.
     */
    find(name: string): Effect.Effect<Option.Option<Did>, AtprotoError>
    /**
     * Like `find`, but asks who has the handle now. Handles change hands, so
     * giving someone access has to use this.
     */
    findNow(name: string): Effect.Effect<Option.Option<Did>, AtprotoError>
    /** Makes sure the accounts have a name to show. */
    remember(dids: ReadonlyArray<Did>): Effect.Effect<void>
    /** The accounts with the names to show for them. */
    actors(dids: ReadonlyArray<Did>): Effect.Effect<ReadonlyArray<Actor>>
    /** Looks an account's handle up again. */
    refresh(did: Did): Effect.Effect<void>
    /**
     * The PDS that has an account now, if this app follows it. `None` when the
     * account is gone or lives elsewhere.
     */
    home(did: Did): Effect.Effect<Option.Option<Pds>, AtprotoError>
    /** For the firehose, which wants one. */
    readonly resolver: IdResolver
  }
>()('circles-effect/server/Identities') {
  static readonly layer = Layer.effect(
    Identities,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { pds, plcUrl } = yield* Settings
      const pdses = yield* followedPdses
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl(pds.internalUrl)),
      )
      const resolver = new IdResolver({ plcUrl })
      // A `did:web` is a host name, which would be asked for the DID document.
      resolver.did.methods.delete('web')

      // The PDS checks that the account and the handle point at each other.
      const resolveHandle = Effect.fn('Identities.resolveHandle')(
        function* (handle: string) {
          const response = yield* http.get('/xrpc/com.atproto.identity.resolveHandle', {
            urlParams: { handle },
          })
          // An unknown handle and a malformed one are both a 400.
          if (response.status === 400) return Option.none<Did>()
          const { did } = yield* HttpClientResponse.filterStatusOk(response).pipe(
            Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ did: Did }))),
          )
          return Option.some(did)
        },
        Effect.mapError((cause) => new AtprotoError({ code: undefined, cause })),
      )

      const byHandle = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ did: Did }),
        execute: (handle) => sql`SELECT did FROM actor WHERE handle = ${handle}`,
      })

      const findNamed = SqlSchema.findAll({
        Request: Schema.Array(Did),
        Result: Schema.Struct({ did: Did }),
        execute: (dids) =>
          sql`SELECT did FROM actor WHERE handle IS NOT NULL AND ${sql.in('did', dids)}`,
      })

      const save = Effect.fnUntraced(function* (did: Did, handle: string | null) {
        yield* sql`UPDATE actor SET handle = NULL WHERE handle = ${handle} AND did <> ${did}`
        yield* sql`INSERT INTO actor ${sql.insert({ did, handle })}
          ON CONFLICT (did) DO UPDATE SET handle = excluded.handle`
      })

      const refresh = Effect.fn('Identities.refresh')(function* (did: Did) {
        const document = yield* attempt(() => resolver.did.resolve(did, true)).pipe(
          Effect.orElseSucceed(() => null),
        )
        const claimed = document?.alsoKnownAs
          ?.find((alias) => alias.startsWith('at://'))
          ?.slice('at://'.length)
          .toLowerCase()
        const confirmed =
          claimed === undefined
            ? Option.none<Did>()
            : yield* resolveHandle(claimed).pipe(Effect.orElseSucceed(() => Option.none<Did>()))
        const handle = Option.contains(confirmed, did) && claimed !== undefined ? claimed : null
        yield* save(did, handle).pipe(Effect.orDie)
      })

      const remember = Effect.fn('Identities.remember')(function* (dids: ReadonlyArray<Did>) {
        const unique = Array.dedupe(dids)
        if (unique.length === 0) return
        const known = yield* findNamed(unique).pipe(Effect.orDie)
        const seen = new Set(known.map(({ did }) => did))
        yield* Effect.forEach(
          unique.filter((did) => !seen.has(did)),
          refresh,
          { concurrency: 8, discard: true },
        )
      })

      const selectActors = SqlSchema.findAll({
        Request: Schema.Array(Did),
        Result: Actor,
        execute: (dids) => sql`
          SELECT did, coalesce(handle, did) AS name FROM actor
          WHERE ${sql.in('did', dids)} ORDER BY name`,
      })

      const home = Effect.fn('Identities.home')(function* (did: Did) {
        const url = yield* attempt(async () => {
          const document = await resolver.did.resolve(did)
          return document === null ? undefined : getPds(document)
        }).pipe(
          // A deleted account leaves a tombstone. The resolver only knows "never existed".
          Effect.catchIf(
            ({ cause }) => Predicate.hasProperty(cause, 'status') && cause.status === 410,
            () => Effect.undefined,
          ),
        )
        return url === undefined
          ? Option.none()
          : Option.fromUndefinedOr(pdses.get(new URL(url).origin))
      })

      const findNow = Effect.fn('Identities.findNow')(function* (input: string) {
        const name = input.toLowerCase()
        if (!isDid(name) && !isValidHandle(name)) return Option.none()
        const did = isDid(name) ? Option.some(name) : yield* resolveHandle(name)
        if (Option.isNone(did) || !did.value.startsWith('did:plc:')) return Option.none()
        return Option.as(yield* home(did.value), did.value)
      })

      return Identities.of({
        actors: (dids) =>
          dids.length === 0 ? Effect.succeed([]) : selectActors(dids).pipe(Effect.orDie),
        resolver,
        refresh,
        remember,
        find: Effect.fn('Identities.find')(function* (input) {
          const known = yield* byHandle(input.toLowerCase()).pipe(Effect.orDie)
          return Option.isSome(known) ? Option.some(known.value.did) : yield* findNow(input)
        }),
        findNow,
        home,
      })
    }),
  )
}
