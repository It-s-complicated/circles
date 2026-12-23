import { type Event, Firehose } from '@atproto/sync'
import { getAndParseRecord, readCarWithRoot, verifyRepo } from '@atproto/repo'
import { Context, Effect, Layer, Option, Schema, Stream } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Did } from '#domain/Circle'
import { Identities } from './Identities.ts'
import { collections, Records } from './Records.ts'
import { Settings } from './Settings.ts'

const RepoList = Schema.Struct({
  cursor: Schema.optionalKey(Schema.String),
  repos: Schema.Array(
    Schema.Struct({ did: Did, rev: Schema.String, active: Schema.optionalKey(Schema.Boolean) }),
  ),
})

/** `paginate` stops on `None`. The state is an Option too, as the first page has no cursor. */
const pageAfter = (cursor: string | undefined) =>
  cursor === undefined ? Option.none() : Option.some(Option.some(cursor))

class SyncError extends Schema.TaggedError<SyncError, { readonly brand: unique symbol }>()(
  'SyncError',
  { cause: Schema.Defect() },
) {}

/**
 * Keeps the index up to date with the public repos on the PDS. On start it
 * fetches the repos that changed while the app was off, or all of them when the
 * index is new. Then it follows the firehose.
 */
export class PublicSync extends Context.Service<
  PublicSync,
  {
    /** Whether the repos have been read once, so the index can answer. */
    readonly started: true
  }
>()('circles-effect/server/PublicSync') {
  static readonly layer = Layer.effect(
    PublicSync,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const records = yield* Records
      const identities = yield* Identities
      const { pdsUrl } = yield* Settings
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl(`${pdsUrl}/xrpc`)),
        HttpClient.filterStatusOk,
      )

      const resync = Effect.fn('PublicSync.resync')(function* (did: Did) {
        const car = yield* http
          .get('/com.atproto.sync.getRepo', { urlParams: { did } })
          .pipe(Effect.flatMap((response) => response.arrayBuffer))
        const attempt = <A>(run: () => Promise<A>) =>
          Effect.tryPromise({ try: run, catch: (cause) => new SyncError({ cause }) })
        const { blocks, root } = yield* attempt(() => readCarWithRoot(new Uint8Array(car)))
        const key = yield* attempt(() => identities.resolver.did.resolveAtprotoKey(did))
        const repo = yield* attempt(() => verifyRepo(blocks, root, did, key))
        const found = yield* Effect.forEach(
          repo.creates.filter(({ collection }) => collections.includes(collection)),
          (entry) =>
            attempt(() => getAndParseRecord(blocks, entry.cid)).pipe(
              Effect.map(({ record }) => ({ ...entry, record })),
            ),
          { concurrency: 1 },
        )
        yield* records.replaceRepo({ space: '', repo: did }, { rev: repo.commit.rev }, found)
        if (found.length > 0) yield* identities.remember([did])
      })

      const listRepos = Stream.paginate(Option.none<string>(), (cursor) =>
        http
          .get('/com.atproto.sync.listRepos', {
            urlParams: { limit: 500, cursor: Option.getOrUndefined(cursor) },
          })
          .pipe(
            Effect.flatMap(HttpClientResponse.schemaBodyJson(RepoList)),
            Effect.map((page) => [page.repos, pageAfter(page.cursor)] as const),
          ),
      )

      const heads = yield* records.heads('')
      yield* listRepos.pipe(
        Stream.filter(({ active, did, rev }) => active !== false && heads.get(did)?.rev !== rev),
        Stream.mapEffect(
          ({ did }) =>
            resync(did).pipe(
              Effect.catch((error) =>
                Effect.logWarning(`Could not read the repo of ${did}`, error),
              ),
            ),
          { concurrency: 8 },
        ),
        Stream.runDrain,
        Effect.orDie,
      )

      const findCursor = SqlSchema.findOneOption({
        Request: Schema.Void,
        Result: Schema.Struct({ cursor: Schema.Int }),
        execute: () => sql`SELECT cursor FROM firehose`,
      })
      const saveCursor = (seq: number) =>
        sql`INSERT INTO firehose ${sql.insert({ id: 1, cursor: seq })}
          ON CONFLICT (id) DO UPDATE SET cursor = excluded.cursor`

      const handle = Effect.fnUntraced(function* (event: Event) {
        const place = { space: '', repo: event.did } as const
        switch (event.event) {
          case 'identity':
            yield* identities.refresh(event.did)
            break
          case 'account':
            yield* event.active ? resync(event.did) : records.removeRepo(place)
            break
          case 'sync':
            yield* resync(event.did)
            break
          case 'create':
          case 'update':
          case 'delete': {
            // A resync may already have gone past this commit.
            const indexed = yield* records.rev(place)
            if (Option.exists(indexed, (rev) => rev > event.rev)) break
            if (event.event === 'delete') {
              yield* records.remove(place, event.collection, event.rkey)
            } else {
              yield* identities.remember([event.did])
              yield* records.put(place, event)
            }
            yield* records.setHead(place, { rev: event.rev })
          }
        }
        // A commit with several records arrives as several events with one
        // number. Stopping between them must replay all of it, and replaying
        // what's already there changes nothing.
        yield* saveCursor(event.seq - 1)
      }, records.transaction)

      const services = yield* Effect.context<never>()
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const firehose = new Firehose({
            service: pdsUrl.replace(/^http/, 'ws'),
            idResolver: identities.resolver,
            filterCollections: collections,
            unauthenticatedHandles: true,
            subscriptionReconnectDelay: 1000,
            getCursor: () =>
              findCursor().pipe(
                // Replaying what a resync already covered is harmless. Starting
                // at "now" could miss what happened since the resync.
                Effect.map(Option.match({ onNone: () => 0, onSome: ({ cursor }) => cursor })),
                Effect.runPromiseWith(services),
              ),
            handleEvent: (event) => Effect.runPromiseWith(services)(handle(event)),
            onError: (error) =>
              Effect.runForkWith(services)(Effect.logWarning('The firehose had an error', error)),
          })
          void firehose.start()
          return firehose
        }),
        (firehose) => Effect.promise(() => firehose.destroy()),
      )
      return PublicSync.of({ started: true })
    }),
  )
}
