import { IdResolver } from '@atproto/identity'
import { isValidHandle } from '@atproto/syntax'
import { Array, Context, Effect, Layer, Option, Schema } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Actor, Did } from '#domain/Circle'
import { attempt, AtprotoError } from './Atproto.ts'
import { Settings } from './Settings.ts'

const isDid = Schema.is(Did)

/** Turns handles into DIDs and back, remembering them in `actor`. */
export class Identities extends Context.Service<
  Identities,
  {
    /** The account a handle or DID names, if there is one. A handle's answer may be old. */
    find(name: string): Effect.Effect<Option.Option<Did>, AtprotoError>
    /**
     * Like `find`, but asks who has the handle now. Handles change hands, so
     * giving someone access has to use this.
     */
    findNow(name: string): Effect.Effect<Option.Option<Did>, AtprotoError>
    /**
     * The account with this handle if it lives on this app's PDS. For names
     * typed by anyone: it asks the PDS and the PLC directory and no other host.
     */
    findLocal(handle: string): Effect.Effect<Option.Option<Did>, AtprotoError>
    /** Makes sure the accounts have a name to show. */
    remember(dids: ReadonlyArray<Did>): Effect.Effect<void>
    /** The accounts with the names to show for them. */
    actors(dids: ReadonlyArray<Did>): Effect.Effect<ReadonlyArray<Actor>>
    /** Looks an account's handle up again. */
    refresh(did: Did): Effect.Effect<void>
    /** For the firehose, which checks commit signatures. */
    readonly resolver: IdResolver
  }
>()('circles-effect/server/Identities') {
  static readonly layer = Layer.effect(
    Identities,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { pdsInternalUrl, pdsUrl, plcUrl } = yield* Settings
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl(pdsInternalUrl)),
      )
      const resolver = new IdResolver({ plcUrl })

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

      const findNow = Effect.fn('Identities.findNow')((input: string) => {
        const name = input.toLowerCase()
        return isDid(name) ? Effect.succeedSome(name) : resolveHandle(name)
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
        findLocal: Effect.fn('Identities.findLocal')(function* (input) {
          const handle = input.toLowerCase()
          if (!isValidHandle(handle)) return Option.none()
          const did = yield* resolveHandle(handle)
          // A `did:web` names a host of its own choice, which would be asked for the document.
          if (Option.isNone(did) || !did.value.startsWith('did:plc:')) return Option.none()
          const { pds } = yield* attempt(() => resolver.did.resolveAtprotoData(did.value, true))
          return new URL(pds).origin === pdsUrl ? did : Option.none()
        }),
      })
    }),
  )
}
