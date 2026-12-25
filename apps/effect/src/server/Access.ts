import { Context, Effect, Layer, Option, Schema } from 'effect'
import { SqlClient, SqlSchema } from 'effect/sql'
import { CircleNotFound, type CircleRef, Did, PdsUnavailable, RecordUri } from '#domain/Circle'
import type { Viewer } from '#domain/Viewer'
import { Agents } from './Agents.ts'
import { Atproto, spaceUri } from './Atproto.ts'
import { Identities } from './Identities.ts'
import { logFailure } from './Logs.ts'
import { SpaceSync } from './SpaceSync.ts'

/**
 * What one viewer may read during one request: everything public, and the
 * private circles in `spaces`. Every read on `Index` takes one.
 *
 * Only this module can make one. The class isn't exported, and the protected
 * field keeps look-alike objects from passing as one.
 */
class GrantedVisibility {
  protected readonly granted = true
  readonly viewer: Did | null
  readonly spaces: ReadonlyArray<string>
  constructor(viewer: Did | null, spaces: ReadonlyArray<string>) {
    this.viewer = viewer
    this.spaces = spaces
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

/**
 * How often to start over when a circle changed while it was read. By then the
 * viewer may have been removed, and what's new isn't for them.
 */
const maxAttempts = 5

/**
 * How many private circles one request asks space hosts about, at most. Anyone
 * can add anyone to a circle, so without a limit they could make every page of
 * someone else slow. Circles the viewer joined come before mere invitations.
 */
const maxCandidates = 100

/**
 * The only way to read a private circle. The circle's space host decides, with a
 * credential issued to the viewer for this request, unless the index has a current
 * copy of the member list with the viewer on it (see `SpaceUpdates`). If the host
 * says no or doesn't answer, the circle isn't there.
 */
export class Access extends Context.Service<
  Access,
  {
    /** Reads from everything the viewer may see, for feeds and lists. */
    all<A, E>(
      viewer: Viewer | null,
      read: (visibility: Visibility) => Effect.Effect<A, E>,
    ): Effect.Effect<A, E>
    /**
     * Reads from one circle. A circle that doesn't exist and one the viewer may
     * not know about take the same path and fail the same way.
     */
    circle<A, E>(
      viewer: Viewer | null,
      ref: CircleRef,
      read: (access: CircleAccess) => Effect.Effect<A, E>,
    ): Effect.Effect<A, E | CircleNotFound | PdsUnavailable>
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
        execute: (viewer) => sql`
          SELECT space FROM candidate WHERE viewer = ${viewer}
          UNION SELECT space FROM member WHERE did = ${viewer}`,
      })

      const suggest = (viewer: Did, space: string) =>
        sql`INSERT INTO candidate ${sql.insert({ viewer, space })} ON CONFLICT DO NOTHING`.pipe(
          Effect.orDie,
          Effect.asVoid,
        )
      const dismiss = (viewer: Did, space: string) =>
        sql`DELETE FROM candidate WHERE viewer = ${viewer} AND space = ${space}`.pipe(Effect.orDie)

      interface Granted {
        readonly space: string
        readonly version: number
      }
      const isCurrent = ({ space, version }: Granted) => spaceSync.version(space) === version

      const grantAll = Effect.fn('Access.grantAll')(function* (viewer: Viewer) {
        const client = yield* agents.client(viewer.did).pipe(Effect.option)
        if (Option.isNone(client)) return []

        const remembered = yield* findCandidates(viewer.did).pipe(Effect.orDie)
        const listed = yield* atproto
          .listSpaces(client.value)
          .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
        const candidates = new Set([...listed, ...remembered.map(({ space }) => space)])
        const granted = yield* Effect.forEach(
          [...candidates].slice(0, maxCandidates),
          (space) =>
            spaceSync.check(client.value, space).pipe(
              Effect.map((version): ReadonlyArray<Granted> => [{ space, version }]),
              Effect.catch((error) =>
                (error.code === 'SpaceNotFound' ? dismiss(viewer.did, space) : Effect.void).pipe(
                  Effect.as([]),
                ),
              ),
            ),
          { concurrency: 8 },
        )
        return granted.flat()
      })

      const all: Access['Service']['all'] = Effect.fn('Access.all')(function* (viewer, read) {
        const did = viewer?.did ?? null
        for (let attempt = 0; viewer !== null && attempt < maxAttempts; attempt++) {
          const granted = yield* grantAll(viewer)
          const result = yield* read(
            new GrantedVisibility(
              did,
              granted.map(({ space }) => space),
            ),
          )
          if (granted.every(isCurrent)) return result
        }
        return yield* read(new GrantedVisibility(did, []))
      })

      const grantCircle = Effect.fn('Access.grantCircle')(function* (
        viewer: Viewer | null,
        ref: CircleRef,
      ) {
        const owner = yield* identities.find(ref.owner).pipe(
          Effect.tapError((error) => logFailure('An account could not be looked up', error)),
          Effect.mapError(() => new PdsUnavailable()),
          Effect.flatMap(Effect.fromOption(() => new CircleNotFound())),
        )
        const found = yield* findPublic({ owner, key: ref.key }).pipe(Effect.orDie)
        if (Option.isSome(found)) {
          const visibility = new GrantedVisibility(viewer?.did ?? null, [])
          return { access: { circle: found.value, visibility }, granted: [] }
        }
        if (viewer === null) return yield* new CircleNotFound()
        const client = yield* agents
          .client(viewer.did)
          .pipe(Effect.mapError(() => new CircleNotFound()))

        const space = spaceUri(owner, ref.key)
        const version = yield* spaceSync.check(client, space).pipe(
          Effect.tapError((error) =>
            error.code === undefined
              ? logFailure('A private circle could not be checked', error)
              : Effect.void,
          ),
          // No answer at all is the same for any key of this owner, so saying so
          // gives nothing away. Any refusal is "not found".
          Effect.mapError((error) =>
            error.code === undefined ? new PdsUnavailable() : new CircleNotFound(),
          ),
        )
        const circle = yield* findPrivate(space).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fromOption(() => new CircleNotFound())),
        )
        yield* suggest(viewer.did, space)
        const visibility = new GrantedVisibility(viewer.did, [space])
        return { access: { circle, visibility }, granted: [{ space, version }] }
      })

      const circle: Access['Service']['circle'] = Effect.fn('Access.circle')(
        function* (viewer, ref, read) {
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const { access, granted } = yield* grantCircle(viewer, ref)
            const result = yield* Effect.result(read(access))
            if (granted.every(isCurrent)) return yield* Effect.fromResult(result)
          }
          return yield* new PdsUnavailable()
        },
      )

      return Access.of({ all, circle, suggest })
    }),
  )
}
