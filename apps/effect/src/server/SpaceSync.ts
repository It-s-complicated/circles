import type { Client } from '@atproto/lex'
import { parseCid } from '@atproto/lex'
import type { SpaceReader } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { Context, Effect, Layer, Option, RcMap, Schema, Semaphore } from 'effect'
import { SqlClient, SqlSchema } from 'effect/sql'
import type { Did } from '#domain/Circle'
import { attempt, type AtprotoError, type CircleSpace } from './Atproto.ts'
import { Identities } from './Identities.ts'
import { logFailure } from './Logs.ts'
import { Records } from './Records.ts'
import { SpaceUpdates } from './SpaceUpdates.ts'

/**
 * Brings the index up to date with one private circle, as one viewer.
 *
 * There is no background sync and no stored credential: the app can only fetch
 * private records while someone entitled to them is asking.
 */
export class SpaceSync extends Context.Service<
  SpaceSync,
  {
    /**
     * Succeeds only when `client` may read the circle. Any failure means that they
     * must not see it. Returns the version of the circle in the index that this
     * answer is good for. Asks the space host, unless the index knows.
     */
    check(client: Client, uri: string): Effect.Effect<number, AtprotoError>
    /** Like `check`, but always asks, and so has everything written until now. */
    sync(client: Client, uri: string): Effect.Effect<number, AtprotoError>
    /**
     * Changes before anything new about the circle is written to the index. If
     * it's still the one `check` returned, everything read in between was there
     * when the space host said yes.
     */
    version(uri: string): number
    /** Deletes everything known about a circle that no longer exists. */
    forget(uri: string): Effect.Effect<void>
  }
>()('circles-effect/server/SpaceSync') {
  static readonly layer = Layer.effect(
    SpaceSync,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const updates = yield* SpaceUpdates
      const records = yield* Records
      const identities = yield* Identities
      // One sync per space at a time. A slow one can't finish after a newer
      // one and put back what it removed.
      const locks = yield* RcMap.make({ lookup: (_uri: string) => Semaphore.make(1) })

      const versions = new Map<string, number>()
      const version = (uri: string) => versions.get(uri) ?? 0
      const bump = (uri: string) => Effect.sync(() => versions.set(uri, version(uri) + 1))

      const findRev = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ rev: Schema.NullOr(Schema.String) }),
        execute: (uri) => sql`SELECT rev FROM space WHERE uri = ${uri}`,
      })

      const pullRepo = Effect.fn('SpaceSync.pullRepo')(function* (
        space: CircleSpace,
        repo: Did,
        head: SpaceReader.RepoHead | undefined,
      ) {
        const place = { space: space.uri, repo }
        const services = yield* Effect.context<never>()
        const pulled = yield* attempt((signal) =>
          space.pullRepo({
            repo,
            signal,
            ...(head && { head }),
            lookup: (collection, rkey) =>
              records
                .cid(place, collection, rkey)
                .pipe(
                  Effect.map(Option.match({ onNone: () => null, onSome: (cid) => parseCid(cid) })),
                  Effect.runPromiseWith(services),
                ),
          }),
        )
        // Before the write, so a read that sees any of it also sees the new version.
        if (pulled.type !== 'changes' || pulled.changes.length > 0) yield* bump(space.uri)
        switch (pulled.type) {
          case 'empty':
            return yield* records.removeRepo(place)
          case 'snapshot':
            return yield* records.replaceRepo(place, pulled.head, pulled.records)
          case 'changes':
            return yield* records.transaction(
              Effect.gen(function* () {
                yield* Effect.forEach(
                  pulled.changes,
                  ({ cid, collection, record, rkey }) =>
                    cid === null || record === undefined
                      ? records.remove(place, collection, rkey)
                      : records.put(place, { cid, collection, record, rkey }),
                  { concurrency: 1, discard: true },
                )
                yield* records.setHead(place, pulled.head)
              }),
            )
        }
      })

      /** Pulls what changed. Returns whether the whole circle is now up to date. */
      const pull = Effect.fn('SpaceSync.pull')(function* (space: CircleSpace) {
        const writers = new Map<Did, string>()
        yield* attempt(async (signal) => {
          // A repo that changes while listing comes up again: the last entry counts.
          for await (const writer of space.writers({ signal })) {
            if (writer.$type === 'com.atproto.space.defs#repoWrite') {
              writers.set(writer.repo, writer.repoRev)
            } else {
              writers.delete(writer.repo)
            }
          }
        })
        const heads = yield* records.heads(space.uri)
        // Always the full list, so someone the owner removed long ago, whose
        // removal the host has forgotten, is still noticed as missing.
        yield* Effect.forEach(
          heads.keys(),
          (repo) =>
            writers.has(repo as Did)
              ? Effect.void
              : bump(space.uri).pipe(
                  Effect.andThen(records.removeRepo({ space: space.uri, repo: repo as Did })),
                ),
          { concurrency: 1, discard: true },
        )
        const pulled = yield* Effect.forEach(
          writers,
          ([repo, rev]) => {
            const head = heads.get(repo)
            if (head?.rev === rev) return Effect.succeed(true)
            return pullRepo(space, repo, head as SpaceReader.RepoHead | undefined).pipe(
              Effect.as(true),
              // One member's PDS being down or slow must not take the circle down for
              // everyone else. Their last known records stay until it's back.
              Effect.timeout('2 seconds'),
              Effect.catch((error) =>
                logFailure('A repo in a private circle could not be pulled', error).pipe(
                  Effect.as(false),
                ),
              ),
            )
          },
          { concurrency: 16 },
        )
        yield* identities.remember([space.ref.spaceDid, ...writers.keys()])
        return pulled.every(Boolean)
      })

      const forget = Effect.fn('SpaceSync.forget')((uri: string) =>
        records
          .transaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM record WHERE space = ${uri}`
              yield* sql`DELETE FROM repo WHERE space = ${uri}`
              yield* sql`DELETE FROM candidate WHERE space = ${uri}`
              yield* sql`DELETE FROM space WHERE uri = ${uri}`
            }),
          )
          .pipe(Effect.orDie),
      )

      const syncLocked = Effect.fnUntraced(function* (client: Client, uri: string) {
        const { authorize, space } = updates.open(client, uri)
        // The access check. It runs inside the lock, so it is never older than
        // the data it opens up.
        const spaceRev = yield* authorize().pipe(
          Effect.tapError((error) => (error.code === 'SpaceDeleted' ? forget(uri) : Effect.void)),
        )
        const known = yield* findRev(uri).pipe(Effect.orDie)
        const rev = Option.getOrUndefined(known)?.rev ?? undefined
        if (spaceRev !== undefined && spaceRev === rev) return version(uri)

        const complete = yield* pull(space)
        const { skey, spaceDid } = SpaceRef.parse(uri)
        const row = {
          uri,
          owner: spaceDid,
          key: skey,
          rev: complete ? (spaceRev ?? null) : null,
        }
        yield* sql`INSERT INTO space ${sql.insert(row)}
          ON CONFLICT (uri) DO UPDATE SET rev = excluded.rev`.pipe(Effect.orDie)
        // Pulling takes a while, and the viewer may have been removed meanwhile.
        yield* authorize({ renew: true })
        return version(uri)
      })

      const sync: SpaceSync['Service']['sync'] = Effect.fn('SpaceSync.sync')((client, uri) =>
        RcMap.get(locks, uri).pipe(
          Effect.flatMap((lock) => lock.withPermit(syncLocked(client, uri))),
          Effect.scoped,
          Effect.tap(updates.letIn(client.assertDid)),
        ),
      )

      return SpaceSync.of({
        forget,
        version,
        sync,
        check: Effect.fn('SpaceSync.check')(function* (client, uri) {
          // Before looking, so a change after that is noticed.
          const current = version(uri)
          const isReader = yield* updates.isReader(uri, client.assertDid)
          return isReader ? current : yield* sync(client, uri)
        }),
      })
    }),
  )
}
