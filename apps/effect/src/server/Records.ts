import type { LexMap } from '@atproto/lex'
import { lexToJson } from '@atproto/lex'
import type { SpaceReader } from '@atproto/lex-space'
import { AtUri, SpaceRef } from '@atproto/syntax'
import { Clock, Context, Effect, Layer, Option, Schema } from 'effect'
import { SqlClient, SqlSchema } from 'effect/sql'
import { Did, type RecordUri } from '#domain/Circle'
import * as garden from '#lexicons/garden/msg'

/**
 * A reader or writer of a space, by their DID. The PDS of the space's owner keeps
 * these. The SDK doesn't export the lexicon.
 */
const member = 'com.atproto.memberspace.member'
const isMember = Schema.is(Schema.Struct({ read: Schema.Boolean, write: Schema.Boolean }))

/** The collections people write, each with its lexicon. */
const lexicons = new Map(
  [
    garden.group,
    garden.thread,
    garden.post,
    garden.recommend,
    garden.subscription,
    garden.override,
  ].map((lexicon) => [lexicon.$type as string, lexicon.main]),
)

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

export const collections = [...lexicons.keys()]

/** Where a repo's records are: the public network, or one private circle. */
export type Place = { readonly space: '' | (string & {}); readonly repo: Did }

export interface FoundRecord {
  readonly collection: string
  readonly rkey: string
  readonly cid: { toString(): string }
  readonly record: LexMap
}

export type Head = Pick<SpaceReader.RepoHead, 'rev'> & Partial<SpaceReader.RepoHead>

const recordUri = ({ space, repo }: Place, collection: string, rkey: string): RecordUri =>
  (space === ''
    ? AtUri.make(repo, collection, rkey)
    : SpaceRef.parse(space).recordUri(repo, collection as `${string}.${string}.${string}`, rkey)
  ).toString()

/**
 * Writes to the index. Nothing here decides who may read: that's `Access`, and
 * reading is `Index`.
 */
export class Records extends Context.Service<
  Records,
  {
    heads(space: string): Effect.Effect<ReadonlyMap<Did, Head>>
    rev(place: Place): Effect.Effect<Option.Option<string>>
    cid(place: Place, collection: string, rkey: string): Effect.Effect<Option.Option<string>>
    put(place: Place, record: FoundRecord): Effect.Effect<void>
    remove(place: Place, collection: string, rkey: string): Effect.Effect<void>
    /** Makes the index hold exactly `records` for this repo. */
    replaceRepo(place: Place, head: Head, records: Iterable<FoundRecord>): Effect.Effect<void>
    setHead(place: Place, head: Head): Effect.Effect<void>
    removeRepo(place: Place): Effect.Effect<void>
    /** Runs writes as one: all of them happen or none. */
    readonly transaction: <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  }
>()('circles-effect/server/Records') {
  static readonly layer = Layer.effect(
    Records,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findHeads = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({
          did: Did,
          rev: Schema.String,
          state: Schema.NullOr(Schema.Uint8Array),
        }),
        execute: (space) => sql`SELECT did, rev, state FROM repo WHERE space = ${space}`,
      })
      const findRev = SqlSchema.findOneOption({
        Request: Schema.Struct({ space: Schema.String, repo: Did }),
        Result: Schema.Struct({ rev: Schema.String }),
        execute: ({ repo, space }) =>
          sql`SELECT rev FROM repo WHERE space = ${space} AND did = ${repo}`,
      })
      const findCid = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: Schema.Struct({ cid: Schema.String }),
        execute: (uri) => sql`SELECT cid FROM record WHERE uri = ${uri}`,
      })

      const put = Effect.fnUntraced(function* (place: Place, found: FoundRecord) {
        const lexicon = lexicons.get(found.collection)
        const valid =
          found.collection === member
            ? isMember(found.record)
            : lexicon !== undefined && lexicon.$matches(found.record)
        const now = yield* Clock.currentTimeMillis
        const date =
          found.record[found.collection === garden.thread.$type ? 'publishedAt' : 'createdAt']
        const claimed = typeof date === 'string' ? Date.parse(date) : Number.NaN
        // A claimed date in the future would keep a thread on top of "new". Of the
        // owner's decisions the last one counts, so those keep their order.
        const latest = found.collection === garden.override.$type ? Infinity : now
        const row = {
          uri: recordUri(place, found.collection, found.rkey),
          space: place.space,
          repo: place.repo,
          collection: found.collection,
          rkey: found.rkey,
          cid: found.cid.toString(),
          value: valid ? yield* encodeJson(lexToJson(found.record)) : null,
          created_at: Number.isNaN(claimed) ? now : Math.min(claimed, latest),
        }
        yield* sql`INSERT INTO record ${sql.insert(row)}
          ON CONFLICT (uri) DO UPDATE
          SET cid = excluded.cid, value = excluded.value, created_at = excluded.created_at`
      }, Effect.orDie)

      const setHead = Effect.fnUntraced(function* (place: Place, head: Head) {
        const row = {
          space: place.space,
          did: place.repo,
          rev: head.rev,
          state: head.state ?? null,
        }
        yield* sql`INSERT INTO repo ${sql.insert(row)}
          ON CONFLICT (space, did) DO UPDATE SET rev = excluded.rev, state = excluded.state`
      }, Effect.orDie)

      const transaction: Records['Service']['transaction'] = (self) =>
        sql.withTransaction(self).pipe(Effect.catchTag('SqlError', Effect.die))

      const removeRepo = Effect.fnUntraced(function* ({ space, repo }: Place) {
        yield* sql`DELETE FROM record WHERE space = ${space} AND repo = ${repo}`
        yield* sql`DELETE FROM repo WHERE space = ${space} AND did = ${repo}`
      }, Effect.orDie)

      return Records.of({
        transaction,
        put,
        setHead,
        removeRepo: (place) => transaction(removeRepo(place)),
        heads: (space) =>
          findHeads(space).pipe(
            Effect.map(
              (rows) =>
                new Map(
                  rows.map(({ did, rev, state }) => [
                    did,
                    state === null ? { rev } : { rev, state },
                  ]),
                ),
            ),
            Effect.orDie,
          ),
        rev: (place) => findRev(place).pipe(Effect.map(Option.map(({ rev }) => rev)), Effect.orDie),
        cid: (place, collection, rkey) =>
          findCid(recordUri(place, collection, rkey)).pipe(
            Effect.map(Option.map(({ cid }) => cid)),
            Effect.orDie,
          ),
        remove: (place, collection, rkey) =>
          sql`DELETE FROM record WHERE uri = ${recordUri(place, collection, rkey)}`.pipe(
            Effect.orDie,
            Effect.asVoid,
          ),
        replaceRepo: Effect.fn('Records.replaceRepo')((place, head, records) =>
          transaction(
            Effect.gen(function* () {
              yield* removeRepo(place)
              yield* Effect.forEach(records, (record) => put(place, record), {
                concurrency: 1,
                discard: true,
              })
              yield* setHead(place, head)
            }),
          ),
        ),
      })
    }),
  )
}
