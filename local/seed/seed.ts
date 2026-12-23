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
import {
  circles,
  devPassword,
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
 * PDS's own API, like any app would. A circle that's already there is left
 * alone, with everything people changed in it, so running it again is safe.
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

    const groupUri = uri(circle.owner, garden.group.$type, key.rkey)
    const entries: [Entry, ...Array<Entry>] = [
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
      add(by, '11 minutes', (createdAt) => ({
        $type: garden.subscription.$type,
        group: groupUri,
        createdAt,
      }))
    }
    for (const thread of circle.threads) {
      const uri = add(thread.by, '19 hours', (publishedAt) => ({
        $type: garden.thread.$type,
        group: groupUri,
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

    // The group is what makes a circle show up, and it's written last. So when
    // it's there, everything else was too, and what's missing now was removed by
    // someone. Leave it that way.
    const place = isPrivate ? space : null
    const groups = yield* attempt('look for the circle', () =>
      recordKeys(as(circle.owner), place, garden.group.$type),
    )
    if (groups.has(key.rkey)) return

    const members =
      circle.members === undefined
        ? undefined
        : yield* createSpace(
            as(circle.owner),
            space,
            circle.members.map((name) => as(name).assertDid),
          )
    const [group, ...records] = entries
    yield* Effect.forEach(
      // Whoever was removed since the run that made the space can't write to it.
      new Set(
        records
          .map(({ by }) => by)
          .filter((by) => by === circle.owner || (members?.has(as(by).assertDid) ?? true)),
      ),
      (by) =>
        write(
          as(by),
          place,
          records.filter((entry) => entry.by === by),
        ),
      { concurrency: 4, discard: true },
    )
    yield* write(as(circle.owner), place, [group])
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

const open = (client: Client, space: SpaceRef) =>
  SpaceClient.openSpace(circleSpace, space, { agent: client.agent, safeFetch: fetch })

/** Makes the space if it's missing, and says who its members are. */
const createSpace = (owner: Client, space: SpaceRef, members: ReadonlyArray<l.DidString>) =>
  attempt(`create ${space.toString()}`, async () => {
    const policy = memberspace.policy.$build({ publicRead: false, publicWrite: false })
    try {
      await SpaceClient.createSpace(
        owner.agent,
        circleSpace,
        { skey: space.skey, policy },
        { safeFetch: fetch },
      )
    } catch (cause) {
      // Left behind by a run that was stopped halfway.
      if (!hasCode(cause, 'SpaceAlreadyExists')) throw cause
    }
    const manager = await SpaceManager.open(owner.agent, space, {
      policies: [MemberspacePolicyManager],
    })
    const current = await Array.fromAsync(manager.members(), ({ did }) => did)
    // The owner may have removed people since. Only a space nobody has written to
    // yet is one where the first run didn't get to this.
    const isNew =
      current.length === 0 && (await recordKeys(owner, space, garden.subscription.$type)).size === 0
    if (!isNew) return new Set(current)
    await manager.putMembers(members.map((did) => ({ did, read: true, write: true })))
    return new Set(members)
  })

/** The keys of someone's own records of one kind, in public or in a space. */
const recordKeys = async (client: Client, space: SpaceRef | null, collection: l.NsidString) => {
  const keys = new Set<string>()
  let cursor: string | undefined
  try {
    do {
      const options = { limit: 100, ...(cursor !== undefined && { cursor }) }
      const { body } = await (space === null
        ? client.listRecords(collection, options)
        : open(client, space).listRecords({ ...options, collection }))
      for (const record of body.records) {
        keys.add('uri' in record ? new AtUri(record.uri).rkey : record.rkey)
      }
      cursor = body.cursor
    } while (cursor !== undefined)
  } catch (cause) {
    // The space, or this person's part of it, isn't there yet.
    if (!hasCode(cause, 'SpaceNotFound') && !hasCode(cause, 'RepoNotFound')) throw cause
  }
  return keys
}

/** Writes the entries that aren't in the person's repo yet. */
const write = (client: Client, space: SpaceRef | null, entries: ReadonlyArray<Entry>) =>
  attempt(`write as ${client.assertDid}`, async () => {
    const existing = new Set<string>()
    for (const collection of new Set(entries.map(({ record }) => record.$type))) {
      for (const key of await recordKeys(client, space, collection)) existing.add(key)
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
    await (space === null
      ? client.applyWrites(() => create('repo'))
      : open(client, space).applyWrites(() => create('space')))
  })
