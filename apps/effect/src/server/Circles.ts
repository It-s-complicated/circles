import { type Client, l } from '@atproto/lex'
import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { AtUri, SpaceRef } from '@atproto/syntax'
import { TID } from '@atproto/common-web'
import { Context, DateTime, Effect, Layer, Option, Schedule, Schema } from 'effect'
import {
  AccountNotFound,
  type Actor,
  type Circle,
  CircleNotFound,
  type CircleRef,
  Did,
  type FeedScope,
  type Moderation,
  type NewCircle,
  type NewComment,
  type NewThread,
  NotCircleOwner,
  PdsUnavailable,
  RecordKey,
  type RecordUri,
  SignInRequired,
  type Sort,
  type ThreadDetail,
  ThreadLocked,
  ThreadNotFound,
  type ThreadPage,
  type ThreadRef,
  type VoteDirection,
} from '#domain/Circle'
import type { Viewer } from '#domain/Viewer'
import * as garden from '#lexicons/garden/msg'
import { Access, type CircleAccess, type FoundCircle } from './Access.ts'
import { Agents } from './Agents.ts'
import { attempt, Atproto, type AtprotoError } from './Atproto.ts'
import { Identities } from './Identities.ts'
import { Index } from './Index.ts'
import { logFailure } from './Logs.ts'
import { type Place, Records } from './Records.ts'
import { Settings } from './Settings.ts'
import { SpaceSync } from './SpaceSync.ts'
import { SpaceUpdates } from './SpaceUpdates.ts'

type MaybeViewer = Viewer | null

/** What people can do. Each use case starts by asking `Access`. */
export class Circles extends Context.Service<
  Circles,
  {
    list(
      viewer: MaybeViewer,
      options?: { readonly followedOrPrivate?: boolean },
    ): Effect.Effect<ReadonlyArray<Circle>>
    feed(
      viewer: MaybeViewer,
      options: { readonly scope: FeedScope; readonly sort: Sort; readonly page: number },
    ): Effect.Effect<ThreadPage>
    get(viewer: MaybeViewer, ref: CircleRef): Effect.Effect<Circle, CircleNotFound | PdsUnavailable>
    threads(
      viewer: MaybeViewer,
      ref: CircleRef,
      options: { readonly sort: Sort; readonly page: number },
    ): Effect.Effect<ThreadPage, CircleNotFound | PdsUnavailable>
    thread(
      viewer: MaybeViewer,
      ref: ThreadRef,
    ): Effect.Effect<ThreadDetail, CircleNotFound | ThreadNotFound | PdsUnavailable>

    create(
      viewer: MaybeViewer,
      circle: NewCircle,
    ): Effect.Effect<CircleRef, SignInRequired | PdsUnavailable>
    setFollowing(
      viewer: MaybeViewer,
      ref: CircleRef,
      change: { readonly circle: string; readonly follow: boolean },
    ): Effect.Effect<void, CircleNotFound | SignInRequired | PdsUnavailable>
    createThread(
      viewer: MaybeViewer,
      ref: CircleRef,
      thread: NewThread,
    ): Effect.Effect<ThreadRef, CircleNotFound | SignInRequired | PdsUnavailable>
    comment(
      viewer: MaybeViewer,
      ref: ThreadRef,
      comment: NewComment,
    ): Effect.Effect<
      RecordUri,
      CircleNotFound | ThreadNotFound | ThreadLocked | SignInRequired | PdsUnavailable
    >
    vote(
      viewer: MaybeViewer,
      ref: CircleRef,
      vote: { readonly subject: RecordUri; readonly direction: VoteDirection | null },
    ): Effect.Effect<void, CircleNotFound | ThreadNotFound | SignInRequired | PdsUnavailable>
    /** Only for the circle's owner. `subject` is the thread or one of its comments. */
    moderate(
      viewer: MaybeViewer,
      ref: ThreadRef,
      decision: { readonly subject: RecordUri; readonly action: Moderation },
    ): Effect.Effect<
      void,
      CircleNotFound | ThreadNotFound | NotCircleOwner | SignInRequired | PdsUnavailable
    >

    members(
      viewer: MaybeViewer,
      ref: CircleRef,
    ): Effect.Effect<
      ReadonlyArray<Actor>,
      CircleNotFound | NotCircleOwner | SignInRequired | PdsUnavailable
    >
    setMember(
      viewer: MaybeViewer,
      ref: CircleRef,
      name: string,
      isMember: boolean,
    ): Effect.Effect<
      void,
      CircleNotFound | NotCircleOwner | SignInRequired | AccountNotFound | PdsUnavailable
    >
  }
>()('circles-effect/server/Circles') {
  static readonly layer = Layer.effect(
    Circles,
    Effect.gen(function* () {
      const access = yield* Access
      const agents = yield* Agents
      const atproto = yield* Atproto
      const identities = yield* Identities
      const index = yield* Index
      const records = yield* Records
      const spaceSync = yield* SpaceSync
      const updates = yield* SpaceUpdates
      const { publicUrl } = yield* Settings

      const nextKey = Effect.sync(() => RecordKey.make(TID.nextStr()))
      const now = DateTime.now.pipe(Effect.map((date) => l.toDatetimeString(DateTime.toDate(date))))
      const unavailable = (error: AtprotoError) =>
        logFailure('A PDS refused or did not answer', error).pipe(
          Effect.andThen(new PdsUnavailable()),
        )

      /** Writes come from someone signed in. This is checked before anything is looked up. */
      const signedIn = (viewer: MaybeViewer) =>
        viewer === null
          ? Effect.fail(new SignInRequired())
          : agents.client(viewer.did).pipe(Effect.map((client) => ({ client, viewer })))

      /**
       * Writes to the author's repo in the circle's own place, then waits until
       * the index has it, so what the author sees next includes it.
       *
       * The place comes from the circle `Access` returned and never from the
       * request. `Writes` holds the record being referred to in the same place.
       */
      const write = Effect.fn('Circles.write')(function* (
        client: Client,
        circle: Pick<FoundCircle, 'space'>,
        author: Did,
        writes: ReadonlyArray<Write>,
      ) {
        if (writes.length === 0) return
        yield* Effect.forEach(writes, (item) => assertSamePlace(circle.space, item), {
          concurrency: 1,
          discard: true,
        })
        yield* attempt<unknown>((signal) =>
          circle.space === ''
            ? client.applyWrites(() => writes.map(operation('repo')), { signal })
            : atproto
                .openSpace(client, circle.space)
                .applyWrites(() => writes.map(operation('space')), { signal }),
        ).pipe(Effect.catch(unavailable))
        if (circle.space !== '') yield* updates.wrote(circle.space)

        const place: Place = { space: circle.space, repo: author }
        const indexed = Effect.gen(function* () {
          if (circle.space !== '') yield* spaceSync.sync(client, circle.space)
          const found = yield* Effect.forEach(
            writes,
            (item) =>
              records
                .cid(place, collectionOf(item), item.rkey)
                .pipe(Effect.map((cid) => Option.isSome(cid) === (item.record !== null))),
            { concurrency: 1 },
          )
          return found.every(Boolean)
        })
        // The write is safe on the author's PDS either way, so a slow index is
        // no reason to report a failure and have them post it twice.
        yield* indexed.pipe(
          Effect.orElseSucceed(() => false),
          Effect.repeat({ until: (done) => done, schedule: Schedule.spaced('50 millis') }),
          Effect.timeoutOption('4 seconds'),
        )
      })

      const owned = Effect.fnUntraced(function* (viewer: MaybeViewer, ref: CircleRef) {
        const me = yield* signedIn(viewer)
        const circle = yield* access.circle(me.viewer, ref, ({ circle }) => Effect.succeed(circle))
        if (circle.space === '' || circle.owner !== me.viewer.did) {
          return yield* new NotCircleOwner()
        }
        const manager = yield* attempt((signal) =>
          SpaceManager.open(me.client.agent, SpaceRef.parse(circle.space), {
            policies: [MemberspacePolicyManager],
            signal,
          }),
        ).pipe(Effect.catch(unavailable))
        return { ...me, circle, manager }
      })

      const findCircle = ({ circle, visibility }: CircleAccess) =>
        index
          .circle(visibility, circle.id)
          .pipe(Effect.flatMap(Effect.fromOption(() => new CircleNotFound())))

      const findThread = Effect.fnUntraced(function* (
        { circle, visibility }: CircleAccess,
        { author, rkey }: ThreadRef,
      ) {
        const did = yield* identities
          .find(author)
          .pipe(
            Effect.catch(unavailable),
            Effect.flatMap(Effect.fromOption(() => new ThreadNotFound())),
          )
        return yield* index
          .thread(visibility, circle, did, rkey)
          .pipe(Effect.flatMap(Effect.fromOption(() => new ThreadNotFound())))
      })

      const listMembers = (manager: MemberspacePolicyManager) =>
        attempt(async (signal) => {
          const dids: Array<Did> = []
          for await (const member of manager.members({ signal })) {
            if (member.read) dids.push(member.did)
          }
          return dids
        }).pipe(Effect.catch(unavailable))

      return Circles.of({
        list: Effect.fn('Circles.list')((viewer, options) =>
          access.all(viewer, (visibility) => index.circles(visibility, options)),
        ),
        feed: Effect.fn('Circles.feed')((viewer, options) =>
          access.all(viewer, (visibility) => index.threads(visibility, options)),
        ),
        get: Effect.fn('Circles.get')((viewer, ref) => access.circle(viewer, ref, findCircle)),
        threads: Effect.fn('Circles.threads')((viewer, ref, options) =>
          access.circle(viewer, ref, ({ circle, visibility }) =>
            index.threads(visibility, { ...options, circle }),
          ),
        ),
        thread: Effect.fn('Circles.thread')((viewer, ref) =>
          access.circle(
            viewer,
            ref,
            Effect.fnUntraced(function* (found) {
              const thread = yield* findThread(found, ref)
              const circle = yield* findCircle(found)
              const comments = yield* index.comments(found.visibility, found.circle, thread)
              return { circle, thread, comments }
            }),
          ),
        ),

        create: Effect.fn('Circles.create')(function* (
          maybeViewer,
          { description, isPrivate, name },
        ) {
          const { client, viewer } = yield* signedIn(maybeViewer)
          const createdAt = yield* now
          const group = (key: string) =>
            ({
              $type: garden.group.$type,
              url: `${publicUrl}/c/${viewer.did}/${key}`,
              name,
              ...(description !== '' && { description }),
            }) satisfies CircleRecord
          const groupKey = yield* nextKey
          const subscriptionKey = yield* nextKey

          if (!isPrivate) {
            const uri = AtUri.make(viewer.did, garden.group.$type, groupKey).toString()
            yield* write(client, { space: '' }, viewer.did, [
              { rkey: groupKey, record: group(groupKey) },
              {
                rkey: subscriptionKey,
                record: { $type: garden.subscription.$type, group: uri, createdAt },
              },
            ])
            return { owner: viewer.name, key: groupKey }
          }

          const space = yield* atproto.createSpace(client).pipe(Effect.catch(unavailable))
          const uri = space.ref.recordUri(viewer.did, garden.group.$type, groupKey).toString()
          yield* write(client, { space: space.uri }, viewer.did, [
            { rkey: groupKey, record: group(space.ref.skey) },
            {
              rkey: subscriptionKey,
              record: { $type: garden.subscription.$type, group: uri, createdAt },
            },
          ])
          return { owner: viewer.name, key: RecordKey.make(space.ref.skey) }
        }),

        setFollowing: Effect.fn('Circles.setFollowing')(function* (maybeViewer, ref, change) {
          const { follow } = change
          const { client, viewer } = yield* signedIn(maybeViewer)
          const { circle, own } = yield* access.circle(viewer, ref, ({ circle, visibility }) =>
            index.ownSubscriptions(visibility, circle).pipe(Effect.map((own) => ({ circle, own }))),
          )
          if (circle.id !== change.circle) return yield* new CircleNotFound()
          if (follow && own.length > 0) return
          yield* write(
            client,
            circle,
            viewer.did,
            follow
              ? [
                  {
                    rkey: yield* nextKey,
                    record: {
                      $type: garden.subscription.$type,
                      group: circle.group,
                      createdAt: yield* now,
                    },
                  },
                ]
              : own.map(removal(garden.subscription.$type)),
          )
        }),

        createThread: Effect.fn('Circles.createThread')(function* (maybeViewer, ref, input) {
          const { client, viewer } = yield* signedIn(maybeViewer)
          const circle = yield* access.circle(viewer, ref, ({ circle }) => Effect.succeed(circle))
          // The address can mean another circle by now: its handle moved, or its
          // owner put a public circle under the key of a private one. What was
          // written for one circle must not end up in the other.
          if (circle.id !== input.circle) return yield* new CircleNotFound()
          const createdAt = yield* now
          const rkey = yield* nextKey
          const uri = (
            circle.space === ''
              ? AtUri.make(viewer.did, garden.thread.$type, rkey)
              : SpaceRef.parse(circle.space).recordUri(viewer.did, garden.thread.$type, rkey)
          ).toString()
          yield* write(client, circle, viewer.did, [
            {
              rkey,
              record: {
                $type: garden.thread.$type,
                group: circle.group,
                path: `/t/${viewer.did}/${rkey}`,
                title: input.title,
                publishedAt: createdAt,
              },
            },
            {
              rkey: yield* nextKey,
              record: { $type: garden.post.$type, thread: uri, textContent: input.text, createdAt },
            },
          ])
          return { ...ref, author: viewer.name, rkey }
        }),

        comment: Effect.fn('Circles.comment')(function* (maybeViewer, ref, input) {
          const { replyTo, text } = input
          const { client, viewer } = yield* signedIn(maybeViewer)
          const { circle, thread } = yield* access.circle(
            viewer,
            ref,
            Effect.fnUntraced(function* (found) {
              const thread = yield* findThread(found, ref)
              if (thread.isHidden) return yield* new ThreadNotFound()
              if (replyTo !== null) {
                const answered = yield* index.commentStatus(
                  found.visibility,
                  found.circle,
                  thread,
                  replyTo,
                )
                if (Option.isNone(answered) || answered.value.isHidden) {
                  return yield* new ThreadNotFound()
                }
              }
              if (thread.isLocked && found.circle.owner !== viewer.did) {
                return yield* new ThreadLocked()
              }
              return { circle: found.circle, thread }
            }),
          )
          if (thread.uri !== input.thread) return yield* new ThreadNotFound()
          const rkey = yield* nextKey
          yield* write(client, circle, viewer.did, [
            {
              rkey,
              record: {
                $type: garden.post.$type,
                thread: thread.uri,
                ...(replyTo !== null && { replyTo }),
                textContent: text,
                createdAt: yield* now,
              },
            },
          ])
          return (
            circle.space === ''
              ? AtUri.make(viewer.did, garden.post.$type, rkey)
              : SpaceRef.parse(circle.space).recordUri(viewer.did, garden.post.$type, rkey)
          ).toString()
        }),

        vote: Effect.fn('Circles.vote')(function* (maybeViewer, ref, { direction, subject }) {
          const { client, viewer } = yield* signedIn(maybeViewer)
          const { circle, own } = yield* access.circle(
            viewer,
            ref,
            Effect.fnUntraced(function* ({ circle, visibility }) {
              const isKnown = yield* index.canVoteOn(visibility, circle, subject)
              if (!isKnown) return yield* new ThreadNotFound()
              return { circle, own: yield* index.ownVotes(visibility, circle, subject) }
            }),
          )
          const vote = {
            rkey: yield* nextKey,
            record: {
              $type: garden.recommend.$type,
              subject,
              ...(direction !== null && { direction }),
              createdAt: yield* now,
            },
          } satisfies Write
          yield* write(client, circle, viewer.did, [
            ...own.map(removal(garden.recommend.$type)),
            ...(direction === null ? [] : [vote]),
          ])
        }),

        moderate: Effect.fn('Circles.moderate')(function* (maybeViewer, ref, { action, subject }) {
          const { client, viewer } = yield* signedIn(maybeViewer)
          const { circle, isDone } = yield* access.circle(
            viewer,
            ref,
            Effect.fnUntraced(function* (found) {
              const thread = yield* findThread(found, ref)
              if (found.circle.owner !== viewer.did) return yield* new NotCircleOwner()
              const isAboutHiding = action === 'hide' || action === 'unhide'
              let targetIsHidden: boolean
              if (subject === thread.uri) {
                targetIsHidden = thread.isHidden
              } else if (!isAboutHiding) {
                // Only a thread can be locked or pinned.
                return yield* new ThreadNotFound()
              } else if (subject === thread.hiddenOpening) {
                targetIsHidden = true
              } else {
                const comment = yield* index.commentStatus(
                  found.visibility,
                  found.circle,
                  thread,
                  subject,
                )
                if (Option.isNone(comment)) return yield* new ThreadNotFound()
                targetIsHidden = comment.value.isHidden
              }
              const isInEffect = {
                hide: targetIsHidden,
                unhide: !targetIsHidden,
                lock: thread.isLocked,
                unlock: !thread.isLocked,
                pin: thread.isPinned,
                unpin: !thread.isPinned,
              }
              return { circle: found.circle, isDone: isInEffect[action] }
            }),
          )
          if (isDone) return
          yield* write(client, circle, viewer.did, [
            {
              rkey: yield* nextKey,
              record: {
                $type: garden.override.$type,
                subject,
                action,
                actor: viewer.did,
                createdAt: yield* now,
              },
            },
          ])
        }),

        members: Effect.fn('Circles.members')(function* (viewer, ref) {
          const { circle, manager } = yield* owned(viewer, ref)
          const dids = (yield* listMembers(manager)).filter((did) => did !== circle.owner)
          yield* identities.remember(dids)
          return yield* identities.actors(dids)
        }),
        setMember: Effect.fn('Circles.setMember')(function* (viewer, ref, name, isMember) {
          const { circle, client, manager } = yield* owned(viewer, ref)
          // Another app can have added people from elsewhere, and they can be removed.
          const did = yield* (
            !isMember && Schema.is(Did)(name)
              ? Effect.succeedSome(name)
              : identities.findNow(name.trim().replace(/^@/, ''))
          ).pipe(
            Effect.catch(unavailable),
            Effect.flatMap(Effect.fromOption(() => new AccountNotFound({ account: name }))),
          )
          // The owner's access isn't a membership, so there is nothing to change.
          if (did === circle.owner) return
          yield* attempt((signal) =>
            isMember
              ? manager.putMembers([{ did, read: true, write: true }], { signal })
              : manager.removeMembers([did], { signal }),
          ).pipe(Effect.catch(unavailable))
          yield* updates.wrote(circle.space)
          if (isMember) {
            yield* identities.refresh(did)
            yield* access.suggest(did, circle.space)
          } else {
            // If they were writing just then, the PDS can still list them as a
            // writer, and everyone else would keep seeing what they wrote.
            yield* attempt((signal) =>
              new SpaceManager(manager.agent, manager.ref).removeWriter(did, { signal }),
            ).pipe(Effect.catch(unavailable))
            // Takes the removed member's own records out of the index now.
            yield* spaceSync.sync(client, circle.space).pipe(Effect.ignore)
          }
        }),
      })
    }),
  )
}

type CircleRecord =
  | garden.group.Main
  | garden.thread.Main
  | garden.post.Main
  | garden.recommend.Main
  | garden.override.Main
  | garden.subscription.Main

/** Creates a record, or deletes one when `record` is null. */
type Write =
  | { readonly rkey: string; readonly record: CircleRecord }
  | { readonly rkey: string; readonly record: null; readonly collection: l.NsidString }

const removal =
  (collection: l.NsidString) =>
  (rkey: string): Write => ({ collection, rkey, record: null })

const collectionOf = (write: Write) =>
  write.record === null ? write.collection : write.record.$type

/** The two applyWrites calls take the same operations under different names. */
const operation =
  <const Method extends 'repo' | 'space'>(method: Method) =>
  (write: Write) =>
    write.record === null
      ? {
          $type: `com.atproto.${method}.applyWrites#delete` as const,
          collection: write.collection,
          rkey: write.rkey,
        }
      : {
          $type: `com.atproto.${method}.applyWrites#create` as const,
          collection: write.record.$type,
          rkey: write.rkey,
          value: write.record,
        }

/**
 * The last line of defence before a write leaves: a reference to a private
 * circle in a public record would publish that the circle exists. The use cases
 * only build references from what they looked up in the same place, so a
 * mismatch is a bug, and it stops the write.
 */
export const assertSamePlace = (space: string, { record }: Write): Effect.Effect<void> => {
  const references = Object.entries(record ?? {})
    .filter(([field]) => ['group', 'thread', 'replyTo', 'subject'].includes(field))
    .map(([, uri]) => String(uri))
  const prefix = space === '' ? 'at://' : `${space}/`
  return references.every((uri) => uri.startsWith(prefix))
    ? Effect.void
    : Effect.die(new Error('A record refers to something outside its circle'))
}
