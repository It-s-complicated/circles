import { Clock, Context, Duration, Effect, Layer, Option, Schema } from 'effect'
import { SecureRandom } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Actor, type Did } from '#domain/Circle'
import type { Viewer } from '#domain/Viewer'
import { Settings } from './Settings.ts'

const lifetime = Duration.days(30)

/** Who is signed in, by a random id in a cookie. OAuth tokens never leave the server. */
export class Sessions extends Context.Service<
  Sessions,
  {
    /** The account of the current request, or null when signed out. */
    readonly viewer: Effect.Effect<Viewer | null, never, HttpServerRequest.HttpServerRequest>
    /** Signs the browser in by adding the cookie to a response. */
    start(
      did: Did,
      response: HttpServerResponse.HttpServerResponse,
    ): Effect.Effect<HttpServerResponse.HttpServerResponse>
    /** Ends the current session. */
    readonly end: Effect.Effect<void, never, HttpServerRequest.HttpServerRequest>
    endAll(did: Did): Effect.Effect<void>
    readonly cookieName: string
  }
>()('circles-effect/server/Sessions') {
  static readonly layer = Layer.effect(
    Sessions,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { randomBytes } = yield* SecureRandom.SecureRandom
      const secure = (yield* Settings).publicUrl.startsWith('https:')
      // Cookies ignore the port, so on 127.0.0.1 the name keeps other apps apart.
      const cookieName = `${secure ? '__Host-' : ''}circles-effect`

      const sessionId = HttpServerRequest.HttpServerRequest.pipe(
        Effect.map((request) => Option.fromNullishOr(request.cookies[cookieName])),
      )
      const findViewer = SqlSchema.findOneOption({
        Request: Schema.Struct({ id: Schema.String, now: Schema.Int }),
        Result: Actor,
        execute: ({ id, now }) => sql`
          SELECT s.did, coalesce(a.handle, s.did) AS name
          FROM session s LEFT JOIN actor a ON a.did = s.did
          WHERE s.id = ${id} AND s.expires_at > ${now}`,
      })

      return Sessions.of({
        cookieName,
        viewer: Effect.gen(function* () {
          const id = yield* sessionId
          if (Option.isNone(id)) return null
          const now = yield* Clock.currentTimeMillis
          const viewer = yield* findViewer({ id: id.value, now }).pipe(Effect.orDie)
          return Option.getOrNull(viewer)
        }).pipe(Effect.withSpan('Sessions.viewer')),
        start: Effect.fn('Sessions.start')(function* (did, response) {
          const id = Base64Url.encode(yield* randomBytes(32))
          const now = yield* Clock.currentTimeMillis
          yield* sql`DELETE FROM session WHERE expires_at <= ${now}`
          yield* sql`INSERT INTO session ${sql.insert({
            id,
            did,
            expires_at: now + Duration.toMillis(lifetime),
          })}`
          return yield* HttpServerResponse.setCookie(response, cookieName, id, {
            httpOnly: true,
            maxAge: lifetime,
            path: '/',
            sameSite: 'lax',
            secure,
          })
        }, Effect.orDie),
        end: Effect.gen(function* () {
          const id = yield* sessionId
          if (Option.isSome(id)) yield* sql`DELETE FROM session WHERE id = ${id.value}`
        }).pipe(Effect.orDie),
        endAll: (did) =>
          sql`DELETE FROM session WHERE did = ${did}`.pipe(Effect.orDie, Effect.asVoid),
      })
    }),
  )
}
