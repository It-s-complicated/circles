import { type Event, Firehose } from '@atproto/sync'
import { getAndParseRecord, readCarWithRoot, verifyRepo } from '@atproto/repo'
import { Context, Effect, Layer, Option, RcMap, Schedule, Schema, Semaphore, Stream } from 'effect'
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { Did } from '#domain/Circle'
import { Identities } from './Identities.ts'
import { logFailure } from './Logs.ts'
import { collections, Records } from './Records.ts'
import { followedPdses, type Pds, Settings } from './Settings.ts'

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

/** How long to wait for one answer. After that, a PDS counts as one that is off. */
const patience = '10 seconds'

/** How long one comparison may fetch from another PDS. Longer than `patience`, so each gets further. */
const patienceForAll = '15 seconds'

/** What `getRepo` says about an account that isn't active any more. */
const Refusal = Schema.Struct({ error: Schema.String })
const inactive = new Set(['RepoNotFound', 'RepoTakendown', 'RepoSuspended', 'RepoDeactivated'])

/**
 * Keeps the index up to date with the public repos on every PDS this app follows.
 *
 * There is one way into the index: fetch a whole repo, verify it and put it in
 * place of what was there, in one transaction. Two things say whose repo to
 * fetch. The firehose makes it quick. Comparing the revision of every repo makes
 * it complete, so nothing an event leaves out, or a failed fetch, is missing for
 * longer than `compareEvery`. A repo always comes from the PDS that its account's
 * DID document names, whichever one spoke of it.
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
      const { pds: ownPds } = yield* Settings
      const pdses = [...(yield* followedPdses).values()]
      const client = yield* HttpClient.HttpClient
      const httpOf = ({ internalUrl }: Pds) =>
        client.pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl(`${internalUrl}/xrpc`)))
      const attempt = <A>(run: () => Promise<A>) =>
        Effect.tryPromise({ try: run, catch: (cause) => new SyncError({ cause }) })

      const pull = Effect.fn('PublicSync.pull')(function* (did: Did) {
        const place = { space: '', repo: did } as const
        const home = yield* identities.home(did)
        if (Option.isNone(home)) return yield* records.removeRepo(place)
        const response = yield* httpOf(home.value).get('/com.atproto.sync.getRepo', {
          urlParams: { did },
        })
        if (response.status === 400) {
          const { error } = yield* HttpClientResponse.schemaBodyJson(Refusal)(response)
          if (inactive.has(error)) return yield* records.removeRepo(place)
        }
        const car = yield* HttpClientResponse.filterStatusOk(response).pipe(
          Effect.flatMap((ok) => ok.arrayBuffer),
        )
        const { blocks, root } = yield* attempt(() => readCarWithRoot(new Uint8Array(car)))
        // Without the signature. This is the PDS that has the account's key, so it
        // would prove nothing. And after a move it's the old PDS's until the next write.
        const repo = yield* attempt(() => verifyRepo(blocks, root, did))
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

      // One at a time for each account, so a slow answer can't replace what a later
      // one brought. A slow PDS only holds up its own people.
      const locks = yield* RcMap.make({ lookup: (_did: Did) => Semaphore.make(1) })
      /** Repos that could not be read, the one that was tried the longest ago first. */
      const failed = new Set<Did>()
      const refresh = (did: Did) =>
        RcMap.get(locks, did).pipe(
          Effect.flatMap((lock) => lock.withPermit(pull(did).pipe(Effect.timeout(patience)))),
          Effect.scoped,
          Effect.tap(() => Effect.sync(() => failed.delete(did))),
          Effect.catchCause((cause) => {
            failed.delete(did)
            failed.add(did)
            return Effect.logWarning(`Could not read the repo of ${did}`, cause)
          }),
        )

      const listRepos = (pds: Pds) =>
        Stream.paginate(Option.none<string>(), (cursor) =>
          httpOf(pds)
            .get('/com.atproto.sync.listRepos', {
              urlParams: { limit: 500, cursor: Option.getOrUndefined(cursor) },
            })
            .pipe(
              Effect.flatMap(HttpClientResponse.filterStatusOk),
              Effect.flatMap(HttpClientResponse.schemaBodyJson(RepoList)),
              Effect.map((page) => [page.repos, pageAfter(page.cursor)] as const),
              Effect.timeout(patience),
            ),
        ).pipe(
          Stream.runCollect,
          Effect.map((repos) => repos.filter((repo) => repo.active !== false)),
        )
      const compare = Effect.gen(function* () {
        const heads = yield* records.heads('')
        const lists = yield* Effect.forEach(
          pdses,
          (pds) =>
            listRepos(pds).pipe(
              Effect.map((repos) => Option.some({ pds, repos })),
              Effect.catch((error) =>
                // The app is of no use without its own PDS. Another one joins when it's back.
                pds === ownPds
                  ? Effect.fail(error)
                  : logFailure(`Could not list the repos of ${pds.url}`, error).pipe(
                      Effect.as(Option.none()),
                    ),
              ),
            ),
          { concurrency: 'unbounded' },
        )
        const answers = lists.filter(Option.isSome).map(({ value }) => value)
        // The ones that failed go last. Otherwise a repo that never arrives would use up
        // the time of those behind it, every time.
        const refreshAll = (dids: ReadonlyArray<Did>) => {
          const wanted = new Set(dids)
          for (const did of failed) if (wanted.delete(did)) wanted.add(did)
          return Effect.forEach([...wanted], refresh, { concurrency: 1, discard: true })
        }
        yield* Effect.forEach(
          answers,
          ({ pds, repos }) => {
            const changed = repos.filter(({ did, rev }) => heads.get(did)?.rev !== rev)
            const refreshed = refreshAll(changed.map(({ did }) => did))
            // The app starts after the first time. The next one goes on from there.
            return pds === ownPds ? refreshed : refreshed.pipe(Effect.timeoutOption(patienceForAll))
          },
          { concurrency: 'unbounded', discard: true },
        )
        const listed = new Set(answers.flatMap(({ repos }) => repos.map(({ did }) => did)))
        const unlisted = [...heads.keys()].filter((did) => !listed.has(did))
        // Nobody is gone just because their PDS didn't answer, or because it's unclear which it is.
        const isGone = (did: Did) =>
          identities.home(did).pipe(
            Effect.map(
              Option.match({
                onNone: () => true,
                onSome: (home) => answers.some(({ pds }) => pds === home),
              }),
            ),
            Effect.orElseSucceed(() => false),
          )
        yield* refreshAll(
          answers.length === pdses.length
            ? unlisted
            : yield* Effect.filter(unlisted, isGone, { concurrency: 8 }),
        )
      })
      yield* compare.pipe(Effect.orDie)
      yield* compare.pipe(
        Effect.catch((error) => logFailure('Could not list the repos of the PDS', error)),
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
      const follow = ({ internalUrl }: Pds) =>
        Effect.sync(() => {
          // Not stored, as comparing covers what happened while the app was off.
          // What's already indexed is skipped.
          let cursor = 0
          const firehose = new Firehose({
            service: internalUrl.replace(/^http/, 'ws'),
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
        })
      yield* Effect.forEach(
        pdses,
        (pds) =>
          Effect.acquireRelease(follow(pds), (firehose) =>
            Effect.promise(() => firehose.destroy()),
          ),
        { concurrency: 1, discard: true },
      )
      return PublicSync.of({ started: true })
    }),
  )
}
