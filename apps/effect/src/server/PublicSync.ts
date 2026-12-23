import { type Event, Firehose } from '@atproto/sync'
import { getAndParseRecord, readCarWithRoot, verifyRepo } from '@atproto/repo'
import { Context, Effect, Layer, Option, Schedule, Schema, Semaphore, Stream } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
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

const compareEvery = '10 seconds'

/** What `getRepo` says about an account that isn't active any more. */
const Refusal = Schema.Struct({ error: Schema.String })
const inactive = new Set(['RepoNotFound', 'RepoTakendown', 'RepoSuspended', 'RepoDeactivated'])

/**
 * Keeps the index up to date with the public repos on the PDS.
 *
 * There is one way into the index: fetch a whole repo, verify it and put it in
 * place of what was there, in one transaction. Two things say whose repo to
 * fetch. The firehose makes it quick. Comparing the revision of every repo makes
 * it complete, so nothing an event leaves out, or a failed fetch, is missing for
 * longer than `compareEvery`.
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
      const records = yield* Records
      const identities = yield* Identities
      const { pdsInternalUrl } = yield* Settings
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl(`${pdsInternalUrl}/xrpc`)),
      )
      const attempt = <A>(run: () => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (cause) => new SyncError({ cause }) })

      const pull = Effect.fn('PublicSync.pull')(function* (did: Did) {
        const place = { space: '', repo: did } as const
        const response = yield* http.get('/com.atproto.sync.getRepo', { urlParams: { did } })
        if (response.status === 400) {
          const { error } = yield* HttpClientResponse.schemaBodyJson(Refusal)(response)
          if (inactive.has(error)) return yield* records.removeRepo(place)
        }
        const car = yield* HttpClientResponse.filterStatusOk(response).pipe(
          Effect.flatMap((ok) => ok.arrayBuffer),
        )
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
        yield* records.replaceRepo(place, { rev: repo.commit.rev }, found)
        if (found.length > 0) yield* identities.remember([did])
      })

      // One at a time, so a slow answer can't replace what a later one brought.
      const oneAtATime = yield* Semaphore.make(1)
      const refresh = (did: Did) =>
        oneAtATime
          .withPermit(pull(did))
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning(`Could not read the repo of ${did}`, cause),
            ),
          )

      const listRepos = Stream.paginate(Option.none<string>(), (cursor) =>
        http
          .get('/com.atproto.sync.listRepos', {
            urlParams: { limit: 500, cursor: Option.getOrUndefined(cursor) },
          })
          .pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap(HttpClientResponse.schemaBodyJson(RepoList)),
            Effect.map((page) => [page.repos, pageAfter(page.cursor)] as const),
          ),
      )
      const compare = Effect.gen(function* () {
        const heads = yield* records.heads('')
        const listed = yield* Stream.runCollect(listRepos)
        const active = new Map(
          listed.filter((repo) => repo.active !== false).map(({ did, rev }) => [did, rev]),
        )
        const changed = [...active.keys()].filter((did) => heads.get(did)?.rev !== active.get(did))
        const gone = [...heads.keys()].filter((did) => !active.has(did))
        yield* Effect.forEach([...changed, ...gone], refresh, { concurrency: 1, discard: true })
      })
      yield* compare.pipe(Effect.orDie)
      yield* compare.pipe(
        Effect.catch((error) => Effect.logWarning('Could not list the repos of the PDS', error)),
        Effect.schedule(Schedule.spaced(compareEvery)),
        Effect.forkScoped,
      )

      const handle = Effect.fnUntraced(function* (event: Event) {
        if (event.event === 'identity') return yield* identities.refresh(event.did)
        if (event.event !== 'account' && event.event !== 'sync') {
          // Each record of a commit is an event of its own.
          const indexed = yield* records.rev({ space: '', repo: event.did })
          if (Option.exists(indexed, (rev) => rev >= event.rev)) return
        }
        yield* refresh(event.did)
      })

      const services = yield* Effect.context<never>()
      // Not stored, as comparing covers what happened while the app was off.
      // What's already indexed is skipped.
      let cursor = 0
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const firehose = new Firehose({
            service: pdsInternalUrl.replace(/^http/, 'ws'),
            idResolver: identities.resolver,
            filterCollections: collections,
            // Nothing in an event is used but whose repo to fetch.
            unauthenticatedCommits: true,
            unauthenticatedHandles: true,
            subscriptionReconnectDelay: 1000,
            getCursor: () => cursor,
            handleEvent: (event) =>
              handle(event).pipe(
                Effect.map(() => {
                  cursor = event.seq
                }),
                Effect.runPromiseWith(services),
              ),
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
