import { TID } from '@atproto/common-web'
import { Client, l, XrpcResponseError } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import {
  memberspace,
  MemberspacePolicyManager,
  SpaceClient,
  SpaceManager,
} from '@atproto/lex-space'
import { AtUri, SpaceRef } from '@atproto/syntax'
import { DateTime, Duration, Effect, HashMap, Schema } from 'effect'
import { circle as circleSpace } from '#lexicons/de/einzelmensch/circles'
import * as garden from '#lexicons/garden/msg'
import { devPassword } from '../LocalNetwork.ts'
import {
  circles,
  people,
  type PersonName,
  type SeedCircle,
  type SeedComment,
  type SeedThread,
} from './world.ts'

export class SeedError extends Schema.TaggedError<SeedError, { readonly brand: unique symbol }>()(
  'SeedError',
  { step: Schema.String, cause: Schema.Defect() },
) {}

const attempt = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new SeedError({ step, cause }) })

const hasCode = (cause: unknown, code: string) =>
  cause instanceof XrpcResponseError && cause.error === code

type SeedRecord =
  | garden.group.Main
  | garden.thread.Main
  | garden.post.Main
  | garden.recommend.Main
  | garden.subscription.Main

interface Entry {
  readonly by: PersonName
  readonly rkey: string
  readonly record: SeedRecord
}

/** The dates and keys of the records come from counting up from here, so every run gives the same ones. */
const start = Date.UTC(2026, 11, 1, 7, 30)
const clockId = 14

/**
 * Creates the seeded accounts, circles, threads, comments and votes with the
 * PDS's own API, like any app would. Records that are already there are left
 * alone, so running it again only fills in what is missing.
 */
export const seed = Effect.fn('seed')(function* (options: {
  readonly pdsUrl: string
  readonly publicUrl: string
}) {
  const clients = yield* Effect.forEach(
    people,
    ({ name }) =>
      signIn(options.pdsUrl, name).pipe(Effect.map((client) => [name, client] as const)),
    { concurrency: 4 },
  ).pipe(Effect.map(HashMap.fromIterable))
  const as = (name: PersonName) => HashMap.getUnsafe(clients, name)

  // One circle after another, each with its own week, keeps the keys stable.
  let minutes = 0
  const next = (step: Duration.Input) => {
    minutes += Duration.toMinutes(step)
    const time = start + minutes * 60_000
    return {
      rkey: TID.fromTime(time * 1000, clockId).toString(),
      date: DateTime.toDate(DateTime.makeUnsafe(time)),
    }
  }

  const seedCircle = Effect.fnUntraced(function* (circle: SeedCircle) {
    const owner = as(circle.owner).assertDid
    const key = next('5 hours')
    const isPrivate = circle.members !== undefined
    const space = new SpaceRef(owner, circleSpace.$spaceType, key.rkey)
    /** The same record URI scheme for both kinds of circle, inside or outside the space. */
    const uri = (by: PersonName, collection: l.NsidString, rkey: string) =>
      (isPrivate
        ? space.recordUri(as(by).assertDid, collection, rkey)
        : AtUri.make(as(by).assertDid, collection, rkey)
      ).toString()

    const group = uri(circle.owner, garden.group.$type, key.rkey)
    const entries: Array<Entry> = [
      {
        by: circle.owner,
        rkey: key.rkey,
        record: {
          $type: garden.group.$type,
          url: `${options.publicUrl}/c/${owner}/${key.rkey}` as l.UriString,
          name: circle.name,
          description: circle.description,
        },
      },
    ]
    const add = (
      by: PersonName,
      step: Duration.Input,
      make: (at: l.DatetimeString) => SeedRecord,
    ) => {
      const { date, rkey } = next(step)
      const record = make(l.toDatetimeString(date))
      entries.push({ by, rkey, record })
      return uri(by, record.$type, rkey)
    }
    const addVotes = (subject: l.AtUriString, { down = [], up = [] }: SeedComment | SeedThread) => {
      const vote = (direction: 'up' | 'down') => (by: PersonName) => {
        add(by, '3 minutes', (createdAt) => ({
          $type: garden.recommend.$type,
          subject,
          direction,
          createdAt,
        }))
      }
      up.forEach(vote('up'))
      down.forEach(vote('down'))
    }
    const addComments = (
      thread: l.AtUriString,
      comments: ReadonlyArray<SeedComment> = [],
      replyTo?: l.AtUriString,
    ) => {
      for (const comment of comments) {
        const post = add(comment.by, '37 minutes', (createdAt) => ({
          $type: garden.post.$type,
          thread,
          ...(replyTo !== undefined && { replyTo }),
          textContent: comment.text,
          createdAt,
        }))
        addVotes(post, comment)
        addComments(thread, comment.replies, post)
      }
    }

    for (const by of [circle.owner, ...circle.joined]) {
      add(by, '11 minutes', (createdAt) => ({ $type: garden.subscription.$type, group, createdAt }))
    }
    for (const thread of circle.threads) {
      const uri = add(thread.by, '19 hours', (publishedAt) => ({
        $type: garden.thread.$type,
        group,
        title: thread.title,
        publishedAt,
      }))
      add(thread.by, '1 minute', (createdAt) => ({
        $type: garden.post.$type,
        thread: uri,
        textContent: thread.text,
        createdAt,
      }))
      addVotes(uri, thread)
      addComments(uri, thread.comments)
    }

    if (circle.members !== undefined) {
      yield* createSpace(
        as(circle.owner),
        space,
        circle.members.map((name) => as(name).assertDid),
      )
    }
    yield* Effect.forEach(
      new Set(entries.map(({ by }) => by)),
      (by) =>
        write(
          as(by),
          isPrivate ? space : null,
          entries.filter((entry) => entry.by === by),
        ),
      { concurrency: 4, discard: true },
    )
  })

  yield* Effect.forEach(circles, seedCircle, { concurrency: 1, discard: true })
})

const signIn = (service: string, name: PersonName) => {
  const handle = `${name}.test` as const
  return attempt(`sign in as ${handle}`, () =>
    PasswordSession.login({ service, identifier: handle, password: devPassword }).catch(
      (cause: unknown) => {
        if (!hasCode(cause, 'AuthenticationRequired')) throw cause
        return PasswordSession.createAccount(
          { handle, email: `${name}@example.test`, password: devPassword },
          { service },
        )
      },
    ),
  ).pipe(Effect.map((session) => new Client(session)))
}

/**
 * The group record is written last, so when it's there the circle is complete.
 * Its members may have been changed since, and that is not the seed's to undo.
 */
const createSpace = (owner: Client, space: SpaceRef, members: ReadonlyArray<l.DidString>) =>
  attempt(`create ${space.toString()}`, async () => {
    const opened = SpaceClient.openSpace(circleSpace, space, {
      agent: owner.agent,
      safeFetch: fetch,
    })
    const group = await opened
      .listRecords({ collection: garden.group.$type })
      .catch((cause: unknown) => {
        if (hasCode(cause, 'SpaceNotFound') || hasCode(cause, 'RepoNotFound')) return undefined
        throw cause
      })
    if (group !== undefined && group.body.records.length > 0) return
    await SpaceClient.createSpace(
      owner.agent,
      circleSpace,
      {
        skey: space.skey,
        policy: memberspace.policy.$build({ publicRead: false, publicWrite: false }),
      },
      { safeFetch: fetch },
    )
    const manager = await SpaceManager.open(owner.agent, space, {
      policies: [MemberspacePolicyManager],
    })
    await manager.putMembers(members.map((did) => ({ did, read: true, write: true })))
  })

/** Writes the entries that aren't in the person's repo yet. */
const write = (client: Client, space: SpaceRef | null, entries: ReadonlyArray<Entry>) =>
  attempt(`write as ${client.assertDid}`, async () => {
    const inSpace =
      space && SpaceClient.openSpace(circleSpace, space, { agent: client.agent, safeFetch: fetch })
    const existing = new Set<string>()
    for (const collection of new Set(entries.map(({ record }) => record.$type))) {
      let cursor: string | undefined
      do {
        const options = { limit: 100, ...(cursor !== undefined && { cursor }) }
        const { body } = await (inSpace
          ? inSpace.listRecords({ ...options, collection })
          : client.listRecords(collection, options))
        for (const record of body.records) {
          existing.add('uri' in record ? new AtUri(record.uri).rkey : record.rkey)
        }
        cursor = body.cursor
      } while (cursor !== undefined)
    }
    const missing = entries.filter(({ rkey }) => !existing.has(rkey))
    if (missing.length === 0) return
    const create = <const Method extends 'repo' | 'space'>(method: Method) =>
      missing.map(({ record, rkey }) => ({
        $type: `com.atproto.${method}.applyWrites#create` as const,
        collection: record.$type,
        rkey,
        value: record,
      }))
    await (inSpace
      ? inSpace.applyWrites(() => create('space'))
      : client.applyWrites(() => create('repo')))
  })
