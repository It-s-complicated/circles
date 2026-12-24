import { Effect, Schema } from 'effect'
import { Route } from 'effect/ui'
import { ActorName, CircleRef, CommentSort, RecordKey, Sort } from './domain/Circle.ts'

/** The order and page of a list of threads. Defaults stay out of the URL. */
const list = {
  sort: Sort.pipe(Schema.withDecodingDefaultKey(Effect.succeed('new' as const))),
  page: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(1)),
  ),
}

/**
 * A private circle has the same kind of URL as a public one. The path must not
 * say which it is, because it's what people paste elsewhere.
 */
const circle = { owner: CircleRef.fields.owner, key: CircleRef.fields.key }

export const AppRoute = Route.union({
  Home: Route.make('/', { search: list }),
  Public: Route.make('/public', { search: list }),
  Circles: Route.make('/circles'),
  NewCircle: Route.make('/new'),
  SolidAndEffect: Route.make('/solid-and-effect'),
  SignIn: Route.make('/sign-in', { search: { failed: Schema.optional(Schema.Literal('1')) } }),
  Circle: Route.make('/c/:owner/:key', { params: circle, search: list }),
  NewThread: Route.make('/c/:owner/:key/new', { params: circle }),
  Members: Route.make('/c/:owner/:key/members', { params: circle }),
  Thread: Route.make('/c/:owner/:key/t/:author/:rkey', {
    params: { ...circle, author: ActorName, rkey: RecordKey },
    search: {
      sort: CommentSort.pipe(Schema.withDecodingDefaultKey(Effect.succeed('top' as const))),
    },
  }),
  NotFound: Route.make('/*'),
})
export type AppRoute = typeof AppRoute.Type
