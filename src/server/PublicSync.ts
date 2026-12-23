import { type Event, Firehose } from '@atproto/sync'
import { getAndParseRecord, readCarWithRoot, verifyRepo } from '@atproto/repo'
import {
  Context,
  Effect,
  FiberMap,
  Layer,
  Option,
  Schedule,
  Schema,
  Semaphore,
  Stream,
} from 'effect'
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

/** What `getRepo` says about an account that isn't active any more. */
const Refusal = Schema.Struct({ error: Schema.String })
const inactive = new Set(['RepoNotFound', 'RepoTakendown', 'RepoSuspended', 'RepoDeactivated'])

/**
 * Keeps the index up to date with the public repos on the PDS.
 *
 * There is one way into the index: fetch a whole repo, verify it and put it in
 * place of what was there, in one transaction. The firehose only says whose repo
 * to fetch, so its events may come late, twice, in part or not at all, and the
 * next fetch of that repo still gets everything right.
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
      const { pdsUrl } = yield* Settings
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.prependUrl(`${pdsUrl}/xrpc`)),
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
      const retries = yield* FiberMap.make<Did>()
      /**
       * Fetches a repo now. If that fails it keeps trying in the background, and
       * the other repos don't wait for it.
       */
      const refresh = (did: Did) => {
        const once = oneAtATime.withPermit(pull(did))
        return once.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(`Could not read the repo of ${did}`, cause).pipe(
              Effect.andThen(
                once.pipe(
                  Effect.sandbox,
                  Effect.retry(
                    Schedule.min([Schedule.exponential('500 millis'), Schedule.spaced('1 minute')]),
                  ),
                  FiberMap.run(retries, did),
                ),
              ),
              Effect.asVoid,
            ),
          ),
        )
      }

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
      const heads = yield* records.heads('')
      const listed = yield* listRepos.pipe(Stream.runCollect, Effect.orDie)
      const active = listed.filter((repo) => repo.active !== false)
      const gone = new Set(heads.keys()).difference(new Set(active.map(({ did }) => did)))
      yield* Effect.forEach(gone, (repo) => records.removeRepo({ space: '', repo }), {
        concurrency: 1,
        discard: true,
      })
      yield* Effect.forEach(
        active.filter(({ did, rev }) => heads.get(did)?.rev !== rev),
        ({ did }) => refresh(did),
        { concurrency: 1, discard: true },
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
      // Not stored: the comparison above covers what happened while the app was
      // off. From the start of the PDS's backlog, so nothing falls between that
      // comparison and the connection. What's already indexed is skipped.
      let cursor = 0
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const firehose = new Firehose({
            service: pdsUrl.replace(/^http/, 'ws'),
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
