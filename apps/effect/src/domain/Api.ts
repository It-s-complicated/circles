import { Context, Effect, Schema } from 'effect'
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from 'effect/http-api'
import {
  AccountNotFound,
  Actor,
  ActorName,
  Circle,
  CircleNotFound,
  CircleRef,
  FeedScope,
  Moderation,
  NewCircle,
  NewComment,
  NewThread,
  NotCircleOwner,
  PdsUnavailable,
  RecordUri,
  SignInRequired,
  Sort,
  ThreadDetail,
  ThreadLocked,
  ThreadNotFound,
  ThreadPage,
  ThreadRef,
  VoteDirection,
} from './Circle.ts'
import type { Viewer } from './Viewer.ts'

/** Who is asking, from the session cookie. Null when signed out. */
export class CurrentViewer extends Context.Service<CurrentViewer, Viewer | null>()(
  'circles-effect/domain/Api/CurrentViewer',
) {}

export class CrossOriginRequest extends Schema.TaggedError<
  CrossOriginRequest,
  { readonly brand: unique symbol }
>()('CrossOriginRequest', {}, { httpApiStatus: 403 }) {}

export class ViewerSession extends HttpApiMiddleware.Service<
  ViewerSession,
  { provides: CurrentViewer }
>()('circles-effect/domain/Api/ViewerSession', { error: CrossOriginRequest }) {}

export const Session = Schema.Struct({
  viewer: Schema.NullOr(Actor),
  /** The circles the viewer owns, follows or was added to. */
  circles: Schema.Array(Circle),
})
export type Session = typeof Session.Type

const page = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
  Schema.withDecodingDefaultKey(Effect.succeed(1)),
)
const sort = Sort.pipe(Schema.withDecodingDefaultKey(Effect.succeed('new' as const)))
const circlePath = '/circles/:owner/:key'
/** The `uri` of the circle the viewer is looking at, see `NewThread`. */
const follow = { circle: Schema.String }
const threadPath = `${circlePath}/threads/:author/:rkey`

export class CirclesApi extends HttpApiGroup.make('circles')
  .add(
    HttpApiEndpoint.get('session', '/session', { success: Session, error: PdsUnavailable }),
    HttpApiEndpoint.get('feed', '/feed', {
      query: { scope: FeedScope, sort, page },
      success: ThreadPage,
      error: PdsUnavailable,
    }),
    HttpApiEndpoint.get('list', '/circles', {
      success: Schema.Array(Circle),
      error: PdsUnavailable,
    }),
    HttpApiEndpoint.post('create', '/circles', {
      payload: NewCircle,
      success: CircleRef,
      error: [SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.get('get', circlePath, {
      params: CircleRef.fields,
      success: Circle,
      error: [CircleNotFound, PdsUnavailable],
    }),
    HttpApiEndpoint.get('threads', `${circlePath}/threads`, {
      params: CircleRef.fields,
      query: { sort, page },
      success: ThreadPage,
      error: [CircleNotFound, PdsUnavailable],
    }),
    HttpApiEndpoint.put('follow', `${circlePath}/subscription`, {
      params: CircleRef.fields,
      query: follow,
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.delete('unfollow', `${circlePath}/subscription`, {
      params: CircleRef.fields,
      query: follow,
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.put('vote', `${circlePath}/vote`, {
      params: CircleRef.fields,
      payload: Schema.Struct({ subject: RecordUri, direction: Schema.NullOr(VoteDirection) }),
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, ThreadNotFound, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.post('createThread', `${circlePath}/threads`, {
      params: CircleRef.fields,
      payload: NewThread,
      success: ThreadRef,
      error: [CircleNotFound, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.get('thread', threadPath, {
      params: ThreadRef.fields,
      success: ThreadDetail,
      error: [CircleNotFound, ThreadNotFound, PdsUnavailable],
    }),
    HttpApiEndpoint.post('comment', `${threadPath}/comments`, {
      params: ThreadRef.fields,
      payload: NewComment,
      success: Schema.Struct({ uri: RecordUri }),
      error: [CircleNotFound, ThreadNotFound, ThreadLocked, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.put('moderate', `${threadPath}/moderation`, {
      params: ThreadRef.fields,
      /** `subject` is the thread or one of its comments. */
      payload: Schema.Struct({ subject: RecordUri, action: Moderation }),
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, ThreadNotFound, NotCircleOwner, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.get('members', `${circlePath}/members`, {
      params: CircleRef.fields,
      success: Schema.Array(Actor),
      error: [CircleNotFound, NotCircleOwner, SignInRequired, PdsUnavailable],
    }),
    HttpApiEndpoint.put('addMember', `${circlePath}/members/:member`, {
      params: { ...CircleRef.fields, member: ActorName },
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, NotCircleOwner, SignInRequired, AccountNotFound, PdsUnavailable],
    }),
    HttpApiEndpoint.delete('removeMember', `${circlePath}/members/:member`, {
      params: { ...CircleRef.fields, member: ActorName },
      success: HttpApiSchema.NoContent,
      error: [CircleNotFound, NotCircleOwner, SignInRequired, AccountNotFound, PdsUnavailable],
    }),
  )
  .middleware(ViewerSession) {}

export class SystemApi extends HttpApiGroup.make('system', { topLevel: true }).add(
  HttpApiEndpoint.get('health', '/health', {
    success: Schema.Struct({ service: Schema.Literal('circles-effect') }),
  }),
) {}

export class Api extends HttpApi.make('circles').add(CirclesApi).add(SystemApi).prefix('/api') {}
