import {
  type AtUriString,
  type DidString,
  isValidAtUri,
  isValidDid,
  isValidRecordKey,
} from '@atproto/syntax'
import { Schema } from 'effect'
import { isShort, isSmall, type Limit, limits } from './limits.ts'

const isDid = (value: unknown): value is DidString => isValidDid(value)
const isRecordUri = (value: unknown): value is AtUriString => isValidAtUri(value)

export const Did = Schema.declare(isDid, { identifier: 'Did' })
export type Did = typeof Did.Type

export const RecordKey = Schema.String.pipe(
  Schema.check(Schema.makeFilter(isValidRecordKey)),
  Schema.brand('RecordKey'),
)
export type RecordKey = typeof RecordKey.Type

/** An `at://` URI, or an `at:space/` URI for a record in a private circle. */
export const RecordUri = Schema.declare(isRecordUri, { identifier: 'RecordUri' })
export type RecordUri = typeof RecordUri.Type

/** A handle, or a DID when the account has no valid handle. */
export const ActorName = Schema.NonEmptyString
export const Actor = Schema.Struct({ did: Did, name: ActorName })
export type Actor = typeof Actor.Type

/** How a circle is addressed in URLs and API calls. It never says "private". */
export const CircleRef = Schema.Struct({ owner: ActorName, key: RecordKey })
export type CircleRef = typeof CircleRef.Type

export const ThreadRef = Schema.Struct({
  ...CircleRef.fields,
  author: ActorName,
  rkey: RecordKey,
})
export type ThreadRef = typeof ThreadRef.Type

export const Circle = Schema.Struct({
  ...CircleRef.fields,
  /** Which circle this really is. Handles move, so an address can come to mean another one. */
  uri: Schema.String,
  name: Schema.String,
  description: Schema.String,
  isPrivate: Schema.Boolean,
  /** People with its threads on their home page. A private circle can have members who aren't among them. */
  followers: Schema.Int,
  threads: Schema.Int,
  isOwner: Schema.Boolean,
  isFollowing: Schema.Boolean,
})
export type Circle = typeof Circle.Type

export const VoteDirection = Schema.Literals(['up', 'down'])
export type VoteDirection = typeof VoteDirection.Type

/** What a viewer can vote on: a score and their own vote. */
const votable = {
  uri: RecordUri,
  score: Schema.Int,
  vote: Schema.NullOr(VoteDirection),
}

export const Thread = Schema.Struct({
  ...votable,
  circle: Schema.Struct({
    ...CircleRef.fields,
    name: Schema.String,
    isPrivate: Schema.Boolean,
  }),
  author: Actor,
  rkey: RecordKey,
  /** Empty when the thread is hidden from the viewer. */
  title: Schema.String,
  /** The opening post, cut short in lists. Null when it's hidden from the viewer. */
  text: Schema.NullOr(Schema.String),
  /** The opening post, if it's hidden itself and the viewer can restore it. */
  hiddenOpening: Schema.NullOr(RecordUri),
  createdAt: Schema.DateTimeUtcFromMillis,
  comments: Schema.Int,
  /** Decisions of the circle's owner. Only the owner still sees what is hidden. */
  isHidden: Schema.Boolean,
  isLocked: Schema.Boolean,
  isPinned: Schema.Boolean,
})
export type Thread = typeof Thread.Type

export const Comment = Schema.Struct({
  ...votable,
  /** The comment this one answers, or null when it answers the thread. */
  parent: Schema.NullOr(RecordUri),
  /** Null when the comment is hidden from the viewer. Its text is empty then. */
  author: Schema.NullOr(Actor),
  text: Schema.String,
  createdAt: Schema.DateTimeUtcFromMillis,
  /** If it's hidden from the viewer, `uri` only tells it from the other comments. */
  isHidden: Schema.Boolean,
})
export type Comment = typeof Comment.Type

/**
 * What a circle's owner can do about a thread, and the first two about a
 * comment. Nobody but the owner can post in a locked thread.
 */
export const Moderation = Schema.Literals(['hide', 'unhide', 'lock', 'unlock', 'pin', 'unpin'])
export type Moderation = typeof Moderation.Type

export const Sort = Schema.Literals(['new', 'top'])
export type Sort = typeof Sort.Type

/** The order of a thread's comments, at every level of the conversation. */
export const CommentSort = Schema.Literals(['top', 'new', 'old'])
export type CommentSort = typeof CommentSort.Type

/** The circles the viewer follows, or every public one. */
export const FeedScope = Schema.Literals(['followed', 'public'])
export type FeedScope = typeof FeedScope.Type

export const ThreadPage = Schema.Struct({
  threads: Schema.Array(Thread),
  hasMore: Schema.Boolean,
})
export type ThreadPage = typeof ThreadPage.Type

export const ThreadDetail = Schema.Struct({
  circle: Circle,
  thread: Thread,
  comments: Schema.Array(Comment),
})
export type ThreadDetail = typeof ThreadDetail.Type

const upTo = (limit: Limit) =>
  Schema.Trimmed.pipe(
    Schema.check(Schema.makeFilter((text) => isShort(text, limit) && isSmall(text, limit))),
  )
const trimmed = (limit: Limit) => upTo(limit).pipe(Schema.check(Schema.isNonEmpty()))

export const NewCircle = Schema.Struct({
  name: trimmed(limits.name),
  description: upTo(limits.description),
  isPrivate: Schema.Boolean,
})
export type NewCircle = typeof NewCircle.Type

export const NewThread = Schema.Struct({
  title: trimmed(limits.title),
  text: trimmed(limits.post),
  /** The `uri` of the circle the writer was looking at. A write that would land elsewhere is refused. */
  circle: Schema.String,
})
export type NewThread = typeof NewThread.Type

export const NewComment = Schema.Struct({
  text: trimmed(limits.comment),
  replyTo: Schema.NullOr(RecordUri),
  /** The thread the writer was looking at, as for `NewThread`. */
  thread: RecordUri,
})
export type NewComment = typeof NewComment.Type

/**
 * The circle doesn't exist, or the viewer may not know that it does. The two
 * are never told apart, here or in any response.
 */
export class CircleNotFound extends Schema.TaggedError<
  CircleNotFound,
  { readonly brand: unique symbol }
>()('CircleNotFound', {}, { httpApiStatus: 404 }) {}

export class ThreadNotFound extends Schema.TaggedError<
  ThreadNotFound,
  { readonly brand: unique symbol }
>()('ThreadNotFound', {}, { httpApiStatus: 404 }) {}

export class SignInRequired extends Schema.TaggedError<
  SignInRequired,
  { readonly brand: unique symbol }
>()('SignInRequired', {}, { httpApiStatus: 401 }) {}

/** The circle's owner has locked the thread. */
export class ThreadLocked extends Schema.TaggedError<
  ThreadLocked,
  { readonly brand: unique symbol }
>()('ThreadLocked', {}, { httpApiStatus: 403 }) {}

/** The viewer can read the circle but doesn't own it. */
export class NotCircleOwner extends Schema.TaggedError<
  NotCircleOwner,
  { readonly brand: unique symbol }
>()('NotCircleOwner', {}, { httpApiStatus: 403 }) {}

export class AccountNotFound extends Schema.TaggedError<
  AccountNotFound,
  { readonly brand: unique symbol }
>()('AccountNotFound', { account: Schema.String }, { httpApiStatus: 422 }) {}

/** A PDS this request depends on refused or didn't answer. */
export class PdsUnavailable extends Schema.TaggedError<
  PdsUnavailable,
  { readonly brand: unique symbol }
>()('PdsUnavailable', {}, { httpApiStatus: 502 }) {}
