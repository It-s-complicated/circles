import { AtUri } from '@atproto/syntax'
import { Context, Effect, Layer, Option, Schema } from 'effect'
import { SqlClient, SqlSchema, type Statement } from 'effect/sql'
import {
  Circle,
  Comment,
  type Did,
  type FeedScope,
  RecordUri,
  RecordKey,
  type Sort,
  Thread,
  type ThreadPage,
} from '#domain/Circle'
import type { FoundCircle, Visibility } from './Access.ts'

const pageSize = 20
const excerptLength = 400

interface ListOptions {
  readonly circle?: FoundCircle
  /** Left out for the threads of one circle. */
  readonly scope?: FeedScope
  readonly sort: Sort
  readonly page: number
}

/** Only the owner gets to know which post it is. */
const withoutOpening = (thread: Thread): Thread => ({ ...thread, hiddenOpening: null })

/** Rows are JSON in the shape of the domain types, so their schemas decode them. */
const json = <S extends Schema.Constraint>(schema: S) =>
  Schema.Struct({ json: Schema.fromJsonString(schema) })

/**
 * Reads from the index. Every read takes the viewer's `Visibility` and starts
 * from `visible`, the circles it covers.
 */
export class Index extends Context.Service<
  Index,
  {
    circles(
      visibility: Visibility,
      options?: { readonly followedOrPrivate?: boolean },
    ): Effect.Effect<ReadonlyArray<Circle>>
    circle(visibility: Visibility, id: string): Effect.Effect<Option.Option<Circle>>
    threads(visibility: Visibility, options: ListOptions): Effect.Effect<ThreadPage>
    thread(
      visibility: Visibility,
      circle: FoundCircle,
      author: Did,
      rkey: RecordKey,
    ): Effect.Effect<Option.Option<Thread>>
    /** Hidden ones say nothing but that they are there, unless the viewer owns the circle. */
    comments(
      visibility: Visibility,
      circle: FoundCircle,
      thread: Thread,
    ): Effect.Effect<ReadonlyArray<Comment>>
    /** Whether `uri` is a comment in this thread, and whether the circle's owner hid it. */
    commentStatus(
      visibility: Visibility,
      circle: FoundCircle,
      thread: Thread,
      uri: RecordUri,
    ): Effect.Effect<Option.Option<{ readonly isHidden: boolean }>>
    /** Whether `subject` is a thread or comment in this circle that isn't hidden. */
    canVoteOn(
      visibility: Visibility,
      circle: FoundCircle,
      subject: RecordUri,
    ): Effect.Effect<boolean>
    /** Record keys of the viewer's own votes on a subject, or subscriptions to a circle. */
    ownVotes(
      visibility: Visibility,
      circle: FoundCircle,
      subject: RecordUri,
    ): Effect.Effect<ReadonlyArray<string>>
    ownSubscriptions(
      visibility: Visibility,
      circle: FoundCircle,
    ): Effect.Effect<ReadonlyArray<string>>
  }
>()('circles-effect/server/Index') {
  static readonly layer = Layer.effect(
    Index,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      /** The condition every read has: the circle is one the viewer may read. */
      const visible = ({ spaces }: Visibility) => sql.in('c.space', ['', ...spaces])

      const bool = (condition: Statement.Fragment) => sql`json(iif(${condition}, 'true', 'false'))`
      const handle = (did: string) =>
        sql`coalesce((SELECT handle FROM actor WHERE did = ${sql.literal(did)}), ${sql.literal(did)})`
      const votes = (subject: string, viewer: Did | null) => sql`
        'score', (
          SELECT coalesce(sum(v.value), 0) FROM vote v
          WHERE v.subject = ${sql.literal(subject)}.uri AND v.space = c.space
        ),
        'vote', (
          SELECT iif(v.value > 0, 'up', 'down') FROM vote v
          WHERE v.subject = ${sql.literal(subject)}.uri AND v.space = c.space AND v.voter = ${viewer}
        )`
      /** Whether a decision of the circle's owner about a thread or comment is in effect. */
      const isModerated = (action: 'hide' | 'lock' | 'pin', subject: string) => sql`EXISTS (
        SELECT 1 FROM override o
        WHERE o.subject = ${sql.literal(subject)} AND o.space = c.space
          AND o.author = c.owner AND o.action = ${action}
      )`

      const followed = (viewer: Did | null) => sql`EXISTS (
        SELECT 1 FROM subscription s
        WHERE s.circle = c.id AND s.space = c.space AND s.did = ${viewer}
      )`

      const selectCircles = (
        visibility: Visibility,
        where: ReadonlyArray<Statement.Fragment> = [],
      ) =>
        SqlSchema.findAll({
          Request: Schema.Void,
          Result: json(Circle),
          execute: () => sql`
            SELECT json_object(
              'owner', ${handle('c.owner')}, 'key', c.key, 'uri', c.id,
              'name', c.name, 'description', c.description,
              'isPrivate', ${bool(sql`c.space <> ''`)},
              'followers', (
                SELECT count(DISTINCT s.did) FROM subscription s
                WHERE s.circle = c.id AND s.space = c.space
              ),
              'threads', (
                SELECT count(*) FROM thread t
                WHERE t.circle = c.id AND t.space = c.space AND NOT ${isModerated('hide', 't.uri')}
              ),
              'isOwner', ${bool(sql`c.owner IS ${visibility.viewer}`)},
              'isFollowing', ${bool(followed(visibility.viewer))}
            ) AS json
            FROM circle c
            WHERE ${sql.and([visible(visibility), ...where])}
            ORDER BY c.name COLLATE NOCASE, c.id`,
        })().pipe(
          Effect.map((rows) => rows.map((row) => row.json)),
          Effect.orDie,
        )

      const selectThreads = (
        visibility: Visibility,
        where: ReadonlyArray<Statement.Fragment>,
        options: {
          sort: Sort
          limit: number
          offset: number
          excerpt: boolean
          pinnedFirst?: boolean
        },
      ) =>
        SqlSchema.findAll({
          Request: Schema.Void,
          Result: json(Thread),
          execute: () => sql`
            SELECT json_object(
              'uri', t.uri, 'rkey', t.rkey, 'title', t.title, 'createdAt', t.created_at,
              'circle', json_object(
                'owner', ${handle('c.owner')}, 'key', c.key, 'name', c.name,
                'isPrivate', ${bool(sql`c.space <> ''`)}
              ),
              'author', json_object('did', t.author, 'name', ${handle('t.author')}),
              'hiddenOpening', iif(${isModerated('hide', 't.opening')}, t.opening, NULL),
              'text', iif(${isModerated('hide', 't.opening')} AND ${
                options.excerpt ? sql`true` : sql`c.owner IS NOT ${visibility.viewer}`
              }, NULL, coalesce((
                SELECT ${
                  options.excerpt
                    ? sql`substr(p.value ->> '$.textContent', 1, ${excerptLength})`
                    : sql`p.value ->> '$.textContent'`
                } FROM record p WHERE p.uri = t.opening
              ), '')),
              ${votes('t', visibility.viewer)},
              'comments', (
                SELECT count(*) FROM comment m
                WHERE m.thread = t.uri AND m.space = t.space AND NOT ${isModerated('hide', 'm.uri')}
              ),
              'isHidden', ${bool(isModerated('hide', 't.uri'))},
              'isLocked', ${bool(isModerated('lock', 't.uri'))},
              'isPinned', ${bool(isModerated('pin', 't.uri'))}
            ) AS json
            FROM thread t
            JOIN circle c ON c.id = t.circle AND c.space = t.space
            WHERE ${sql.and([visible(visibility), ...where])}
            ORDER BY ${options.pinnedFirst === true ? isModerated('pin', 't.uri') : sql`true`} DESC, ${
              options.sort === 'top'
                ? sql`json ->> '$.score' DESC, t.created_at DESC`
                : sql`t.created_at DESC`
            }, t.uri
            LIMIT ${options.limit} OFFSET ${options.offset}`,
        })().pipe(
          Effect.map((rows) => rows.map((row) => row.json)),
          Effect.orDie,
        )

      /** The viewer's own records, in the place of this circle and nowhere else. */
      const ownKeys = (visibility: Visibility, { space }: FoundCircle, where: Statement.Fragment) =>
        SqlSchema.findAll({
          Request: Schema.Void,
          Result: Schema.Struct({ rkey: RecordKey }),
          execute: () =>
            sql`SELECT rkey FROM record
              WHERE space = ${space} AND repo = ${visibility.viewer} AND ${where}`,
        })().pipe(
          Effect.map((rows) => rows.map(({ rkey }) => rkey)),
          Effect.orDie,
        )

      return Index.of({
        circles: Effect.fn('Index.circles')((visibility, options) =>
          selectCircles(
            visibility,
            options?.followedOrPrivate === true
              ? [sql`(c.space <> '' OR ${followed(visibility.viewer)})`]
              : [],
          ),
        ),
        circle: Effect.fn('Index.circle')((visibility, id) =>
          selectCircles(visibility, [sql`c.id = ${id}`]).pipe(
            Effect.map(([circle]) => Option.fromNullishOr(circle)),
          ),
        ),
        threads: Effect.fn('Index.threads')(function* (visibility, { circle, page, scope, sort }) {
          const threads = yield* selectThreads(
            visibility,
            [
              ...(circle === undefined ? [] : [sql`c.id = ${circle.id}`]),
              // The owner finds hidden threads in the circle, to restore them.
              ...(circle !== undefined && circle.owner === visibility.viewer
                ? []
                : [sql`NOT ${isModerated('hide', 't.uri')}`]),
              ...(scope === 'followed' ? [followed(visibility.viewer)] : []),
              ...(scope === 'public' ? [sql`c.space = ''`] : []),
            ],
            // One more than a page, to know whether there is a next one.
            {
              sort,
              limit: pageSize + 1,
              offset: (page - 1) * pageSize,
              excerpt: true,
              pinnedFirst: circle !== undefined,
            },
          )
          return {
            threads: threads.slice(0, pageSize).map(withoutOpening),
            hasMore: threads.length > pageSize,
          }
        }),
        thread: Effect.fn('Index.thread')((visibility, circle, author, rkey) =>
          selectThreads(
            visibility,
            [sql`c.id = ${circle.id}`, sql`t.author = ${author}`, sql`t.rkey = ${rkey}`],
            { sort: 'new', limit: 1, offset: 0, excerpt: false },
          ).pipe(
            Effect.map(([thread]) =>
              Option.fromNullishOr(thread).pipe(
                Option.map((thread) => {
                  if (circle.owner === visibility.viewer) return thread
                  return thread.isHidden
                    ? {
                        ...withoutOpening(thread),
                        title: '',
                        text: null,
                        score: 0,
                        vote: null,
                        comments: 0,
                      }
                    : withoutOpening(thread)
                }),
              ),
            ),
          ),
        ),
        comments: Effect.fn('Index.comments')((visibility, circle, thread) => {
          const isOwner = circle.owner === visibility.viewer
          if (thread.isHidden && !isOwner) return Effect.succeed([])
          return SqlSchema.findAll({
            Request: Schema.Void,
            Result: json(Comment),
            execute: () => sql`
              SELECT json_object(
                'uri', m.uri, 'parent', m.parent, 'text', m.text, 'createdAt', m.created_at,
                'author', json_object('did', m.author, 'name', ${handle('m.author')}),
                ${votes('m', visibility.viewer)},
                'isHidden', ${bool(isModerated('hide', 'm.uri'))}
              ) AS json
              FROM comment m
              JOIN thread t ON t.uri = m.thread AND t.space = m.space
              JOIN circle c ON c.id = t.circle AND c.space = t.space
              WHERE ${visible(visibility)} AND t.uri = ${thread.uri}
              ORDER BY m.created_at, m.uri`,
          })().pipe(
            Effect.map((rows) => {
              const comments = rows.map((row) => row.json)
              if (isOwner) return comments
              // The URI of a comment names its author, also where a reply refers to it.
              const names = new Map(
                comments.flatMap(({ isHidden, uri }, at) =>
                  isHidden
                    ? [[uri, AtUri.make('hidden.invalid', 'garden.msg.post', `${at}`).toString()]]
                    : [],
                ),
              )
              const rename = (uri: RecordUri) => names.get(uri) ?? uri
              return comments.map((comment) => ({
                ...comment,
                uri: rename(comment.uri),
                parent: comment.parent && rename(comment.parent),
                ...(comment.isHidden && { author: null, text: '', score: 0, vote: null }),
              }))
            }),
            Effect.orDie,
          )
        }),
        commentStatus: Effect.fn('Index.commentStatus')((visibility, circle, thread, uri) =>
          SqlSchema.findOneOption({
            Request: Schema.Void,
            Result: Schema.Struct({ isHidden: Schema.Int }),
            execute: () => sql`
              SELECT iif(${isModerated('hide', 'm.uri')}, 1, 0) AS isHidden
              FROM comment m
              JOIN thread t ON t.uri = m.thread AND t.space = m.space
              JOIN circle c ON c.id = t.circle AND c.space = t.space
              WHERE ${visible(visibility)} AND c.id = ${circle.id}
                AND t.uri = ${thread.uri} AND m.uri = ${uri}`,
          })().pipe(
            Effect.map(Option.map(({ isHidden }) => ({ isHidden: isHidden === 1 }))),
            Effect.orDie,
          ),
        ),
        canVoteOn: Effect.fn('Index.canVoteOn')((visibility, circle, subject) =>
          sql`
            SELECT 1 FROM thread t
            JOIN circle c ON c.id = t.circle AND c.space = t.space
            WHERE ${visible(visibility)} AND c.id = ${circle.id} AND (
              t.uri = ${subject} OR EXISTS (
                SELECT 1 FROM comment m
                WHERE m.uri = ${subject} AND m.thread = t.uri AND m.space = t.space
                  AND NOT ${isModerated('hide', 'm.uri')}
              )
            ) AND NOT ${isModerated('hide', 't.uri')}
            LIMIT 1`.pipe(
            Effect.map((rows) => rows.length > 0),
            Effect.orDie,
          ),
        ),
        ownVotes: (visibility, circle, subject) =>
          ownKeys(
            visibility,
            circle,
            sql`collection = 'garden.msg.recommend' AND subject = ${subject}`,
          ),
        ownSubscriptions: (visibility, circle) =>
          ownKeys(
            visibility,
            circle,
            sql`collection = 'garden.msg.subscription' AND thread IS NULL AND circle = ${circle.id}`,
          ),
      })
    }),
  )
}
