import { Context, Effect, Layer, Option, Schema } from 'effect'
import { SqlClient, SqlSchema } from 'effect/sql'
import { CircleNotFound, type CircleRef, Did, PdsUnavailable, RecordUri } from '#domain/Circle'
import type { Viewer } from '#domain/Viewer'
import { Agents } from './Agents.ts'
import { Atproto, spaceUri } from './Atproto.ts'
import { Identities } from './Identities.ts'
import { SpaceSync } from './SpaceSync.ts'

/**
 * What one viewer may read during one request: everything public, and the
 * private circles in `spaces`. Every read on `Index` takes one.
 *
 * Only this module can make one. The class isn't exported, and the private
 * field keeps look-alike objects from passing as one.
 */
class GrantedVisibility {
  readonly #granted = true
  readonly viewer: Did | null
  readonly spaces: ReadonlyArray<string>
  constructor(viewer: Did | null, spaces: ReadonlyArray<string>) {
    this.viewer = viewer
    this.spaces = spaces
  }
  static isGranted(value: GrantedVisibility) {
    return value.#granted
  }
}
export type Visibility = GrantedVisibility

/** A circle the viewer may read, as the index stores it. */
export const FoundCircle = Schema.Struct({
  /** The group's URI for a public circle, the space's for a private one. */
  id: Schema.String,
  /** The URI of its group record, which records in the circle refer to. */
  group: RecordUri,
  space: Schema.String,
  owner: Did,
  key: Schema.String,
})
export type FoundCircle = typeof FoundCircle.Type

export interface CircleAccess {
  readonly circle: FoundCircle
  readonly visibility: Visibility
}

/** How many private circles one page asks space hosts about, at most. */
const maxCandidates = 50

/**
 * The only way to read a private circle. The circle's space host decides, on
 * every request, with a credential issued to the viewer for that request. If it
 * says no or doesn't answer, the circle isn't there.
 */
export class Access extends Context.Service<
  Access,
  {
    /** Everything the viewer may read, for feeds and lists. */
    all(viewer: Viewer | null): Effect.Effect<Visibility>
    /**
     * One circle. A circle that doesn't exist and one the viewer may not know
     * about take the same path and fail the same way.
     */
    circle(
      viewer: Viewer | null,
      ref: CircleRef,
    ): Effect.Effect<CircleAccess, CircleNotFound | PdsUnavailable>
    /** Remembers to ask about a private circle when `viewer` opens a feed. */
    suggest(viewer: Did, space: string): Effect.Effect<void>
  }
>()('circles-effect/server/Access') {
  static readonly layer = Layer.effect(
    Access,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const agents = yield* Agents
      const atproto = yield* Atproto
      const identities = yield* Identities
      const spaceSync = yield* SpaceSync

      const findPublic = SqlSchema.findOneOption({
        Request: Schema.Struct({ owner: Did, key: Schema.String }),
        Result: FoundCircle,
        execute: ({ key, owner }) => sql`
          SELECT id, group_uri AS "group", space, owner, key FROM circle
          WHERE space = '' AND owner = ${owner} AND key = ${key}`,
      })
      const findPrivate = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: FoundCircle,
        execute: (uri) =>
          sql`SELECT id, group_uri AS "group", space, owner, key FROM circle WHERE space = ${uri}`,
      })
      const findCandidates = SqlSchema.findAll({
        Request: Did,
        Result: Schema.Struct({ space: Schema.String }),
        execute: (viewer) => sql`SELECT space FROM candidate WHERE viewer = ${viewer}`,
      })

      const suggest = (viewer: Did, space: string) =>
        sql`INSERT INTO candidate ${sql.insert({ viewer, space })} ON CONFLICT DO NOTHING`.pipe(
          Effect.orDie,
          Effect.asVoid,
        )
      const dismiss = (viewer: Did, space: string) =>
        sql`DELETE FROM candidate WHERE viewer = ${viewer} AND space = ${space}`.pipe(Effect.orDie)

      const all = Effect.fn('Access.all')(function* (viewer: Viewer | null) {
        if (viewer === null) return new GrantedVisibility(null, [])
        const client = yield* agents.client(viewer.did).pipe(Effect.option)
        if (Option.isNone(client)) return new GrantedVisibility(null, [])

        const remembered = yield* findCandidates(viewer.did).pipe(Effect.orDie)
        const listed = yield* atproto
          .listSpaces(client.value)
          .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
        const candidates = new Set([...remembered.map(({ space }) => space), ...listed])
        const granted = yield* Effect.forEach(
          [...candidates].slice(0, maxCandidates),
          (space) =>
            spaceSync.sync(client.value, space).pipe(
              Effect.as([space]),
              Effect.catch((error) =>
                (error.code === 'SpaceNotFound' ? dismiss(viewer.did, space) : Effect.void).pipe(
                  Effect.as([]),
                ),
              ),
            ),
          { concurrency: 8 },
        )
        return new GrantedVisibility(viewer.did, granted.flat())
      })

      const circle = Effect.fn('Access.circle')(function* (viewer: Viewer | null, ref: CircleRef) {
        const owner = yield* identities.find(ref.owner).pipe(
          Effect.mapError(() => new PdsUnavailable()),
          Effect.flatMap(Effect.fromOption(() => new CircleNotFound())),
        )
        const found = yield* findPublic({ owner, key: ref.key }).pipe(Effect.orDie)
        if (Option.isSome(found)) {
          return {
            circle: found.value,
            visibility: new GrantedVisibility(viewer?.did ?? null, []),
          }
        }
        if (viewer === null) return yield* new CircleNotFound()
        const client = yield* agents
          .client(viewer.did)
          .pipe(Effect.mapError(() => new CircleNotFound()))

        const space = spaceUri(owner, ref.key)
        yield* spaceSync.sync(client, space).pipe(
          // No answer at all is the same for any key of this owner, so saying so
          // gives nothing away. Any refusal is "not found".
          Effect.mapError((error) =>
            error.code === undefined ? new PdsUnavailable() : new CircleNotFound(),
          ),
        )
        const granted = yield* findPrivate(space).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fromOption(() => new CircleNotFound())),
        )
        yield* suggest(viewer.did, space)
        return { circle: granted, visibility: new GrantedVisibility(viewer.did, [space]) }
      })

      return Access.of({ all, circle, suggest })
    }),
  )
}
