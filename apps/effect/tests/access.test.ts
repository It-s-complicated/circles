import { NodeHttpServer } from '@effect/platform-node'
import { assert, layer } from '@effect/vitest'
import { Context, Effect, Layer, Schema } from 'effect'
import { HttpServer, HttpServerResponse } from 'effect/http'
import { SqlClient } from 'effect/sql'
import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { spaceUri } from '#server/Atproto'
import * as garden from '#lexicons/garden/msg'
import { Access, type Visibility } from '#server/Access'
import { Index } from '#server/Index'
import { type Answer, type Person, TestApp } from './support/TestApp.ts'

/** Appears in every private record below and nowhere else. */
const secret = 'moonflower'

const Ref = Schema.fromJsonString(Schema.Struct({ owner: Schema.String, key: Schema.String }))
const ThreadRef = Schema.fromJsonString(
  Schema.Struct({ author: Schema.String, rkey: Schema.String }),
)
const Detail = Schema.fromJsonString(
  Schema.Struct({
    thread: Schema.Struct({
      uri: Schema.String,
      text: Schema.NullOr(Schema.String),
      hiddenOpening: Schema.NullOr(Schema.String),
      score: Schema.Int,
      comments: Schema.Int,
      vote: Schema.NullOr(Schema.String),
    }),
    comments: Schema.Array(
      Schema.Struct({
        uri: Schema.String,
        text: Schema.String,
        score: Schema.Int,
        author: Schema.NullOr(Schema.Struct({ name: Schema.String })),
        isHidden: Schema.Boolean,
      }),
    ),
  }),
)

const read =
  <A>(schema: Schema.Codec<A, string>) =>
  ({ body, status }: Answer) => {
    assert.strictEqual(status, 200, body)
    return Schema.decodeEffect(schema)(body)
  }
const ok = ({ body, status }: Answer) => Effect.sync(() => assert.isBelow(status, 300, body))

const followedFeed = ['new', 'top'].map((sort) => `/api/feed?scope=followed&sort=${sort}`)
const publicFeed = ['new', 'top'].map((sort) => `/api/feed?scope=public&sort=${sort}`)

/** A private circle with something in every table, and a public one beside it. */
const makeWorld = Effect.fn('makeWorld')(function* (prefix: string) {
  const app = yield* TestApp
  const [owner, member, removed, outsider] = yield* Effect.all(
    [
      app.person(`${prefix}-owner`),
      app.person(`${prefix}-member`),
      app.person(`${prefix}-removed`),
      app.person(`${prefix}-outsider`),
    ],
    { concurrency: 4 },
  )
  const create = (name: string, isPrivate: boolean) =>
    app
      .request(owner, 'POST', '/api/circles', { name, description: `About ${name}`, isPrivate })
      .pipe(
        Effect.flatMap(read(Ref)),
        Effect.map(({ key, owner: name }) => `/api/circles/${name}/${key}`),
      )
  const thread = (as: Person, circle: string, title: string) =>
    app.uriOf(as, circle).pipe(
      Effect.flatMap((uri) =>
        app.request(as, 'POST', `${circle}/threads`, { title, text: `${title} text`, circle: uri }),
      ),
      Effect.flatMap(read(ThreadRef)),
      Effect.map(({ author, rkey }) => `${circle}/threads/${author}/${rkey}`),
    )
  const detail = (as: Person | null, path: string) =>
    app.request(as, 'GET', path).pipe(Effect.flatMap(read(Detail)))

  const publicCircle = yield* create('Open garden', false)
  const publicThread = yield* thread(member, publicCircle, 'Tomatoes')
  const circle = yield* create(`${secret} club`, true)
  for (const person of [member, removed]) {
    yield* app.request(owner, 'PUT', `${circle}/members/${person.name}`).pipe(Effect.flatMap(ok))
  }
  const privateThread = yield* thread(member, circle, `${secret} plans`)
  const removedThread = yield* thread(removed, circle, `${secret} from someone who left`)
  const subject = yield* app.uriOf(owner, privateThread)
  for (const person of [owner, removed]) {
    yield* app
      .request(person, 'POST', `${privateThread}/comments`, {
        text: `${secret} by ${person.name}`,
        replyTo: null,
        thread: subject,
      })
      .pipe(Effect.flatMap(ok))
  }
  const uri = yield* app.uriOf(owner, circle)
  const subscription = `${circle}/subscription?circle=${encodeURIComponent(uri)}`
  for (const person of [owner, member, removed]) {
    yield* app.request(person, 'PUT', subscription).pipe(Effect.flatMap(ok))
    yield* app
      .request(person, 'PUT', `${circle}/vote`, { subject, direction: 'up' })
      .pipe(Effect.flatMap(ok))
  }
  return {
    app,
    owner,
    member,
    removed,
    outsider,
    detail,
    thread,
    publicCircle,
    publicThread,
    circle,
    privateThread,
    removedThread,
    subject,
    uri,
    subscription,
    reads: [
      '/api/session',
      '/api/circles',
      ...followedFeed,
      circle,
      `${circle}/threads`,
      `${circle}/threads?sort=top`,
      privateThread,
      removedThread,
      `${circle}/members`,
    ],
  }
})

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('access', (it) => {
  it.effect('members read a private circle everywhere, and nobody else does anywhere', () =>
    Effect.gen(function* () {
      const world = yield* makeWorld('read')
      const { app, circle, member, outsider, owner, removed } = world

      for (const person of [owner, member, removed]) {
        for (const path of world.reads) {
          const answer = yield* app.request(person, 'GET', path)
          const label = `${person.name} ${path}`
          if (path.endsWith('/members') && person !== owner) {
            assert.strictEqual(answer.status, 403, label)
            for (const { name } of [member, removed]) assert.notInclude(answer.body, name, label)
            continue
          }
          assert.strictEqual(answer.status, 200, label)
          assert.include(answer.body, path.endsWith('/members') ? member.name : secret, label)
        }
      }

      yield* app
        .request(owner, 'DELETE', `${circle}/members/${removed.name}`)
        .pipe(Effect.flatMap(ok))
      const key = circle.split('/').at(-1) ?? ''
      for (const person of [owner, member, removed, outsider, null]) {
        for (const path of publicFeed) {
          const { body } = yield* app.request(person, 'GET', path)
          assert.include(body, 'Tomatoes')
          assert.notInclude(body, secret, `${person?.name ?? 'signed out'} ${path}`)
        }
      }
      for (const person of [removed, outsider, null]) {
        for (const path of world.reads) {
          const { body, headers, status } = yield* app.request(person, 'GET', path)
          const label = `${person?.name ?? 'signed out'} ${path}`
          assert.strictEqual(headers['cache-control'], 'private, no-store', label)
          assert.strictEqual(status, path.includes(key) ? expectedStatus(path, person) : 200, label)
          assert.notInclude(body, secret, label)
          assert.notInclude(body, key, label)
        }
      }
    }),
  )

  it.effect('unfollowing a private circle takes it off the home page and keeps the access', () =>
    Effect.gen(function* () {
      const world = yield* makeWorld('unfollow')
      const { app, circle, member, privateThread, subscription } = world
      const get = (path: string) => app.request(member, 'GET', path)

      yield* app.request(member, 'DELETE', subscription).pipe(Effect.flatMap(ok))
      for (const path of followedFeed) assert.notInclude((yield* get(path)).body, secret)
      for (const path of [circle, privateThread, '/api/circles', '/api/session']) {
        assert.include((yield* get(path)).body, secret, path)
      }

      yield* app.request(member, 'PUT', subscription).pipe(Effect.flatMap(ok))
      for (const path of followedFeed) assert.include((yield* get(path)).body, secret)
    }),
  )

  it.effect('a private circle looks exactly like one that does not exist', () =>
    Effect.gen(function* () {
      const { app, circle, member, outsider, owner, removed, subject, ...world } =
        yield* makeWorld('missing')
      yield* app.request(owner, 'DELETE', `${circle}/members/${removed.name}`)
      const missing = circle.replace(/[^/]+$/, '3mb2missing22')
      const attempts = [
        ...['', '/threads', '/members', world.privateThread.slice(circle.length)].map(
          (path) => ['GET', path] as const,
        ),
        ['PUT', world.subscription.slice(circle.length)] as const,
        ['DELETE', world.subscription.slice(circle.length)] as const,
        ['PUT', '/vote', { subject, direction: 'up' }] as const,
        ['POST', '/threads', { title: 'Hi', text: 'Hi', circle: world.uri }] as const,
        [
          'PUT',
          `${world.privateThread.slice(circle.length)}/moderation`,
          { subject, action: 'hide' },
        ] as const,
        ['PUT', `/members/${member.name}`] as const,
        ['PUT', '/members/nobody.test'] as const,
        ['DELETE', `/members/${member.name}`] as const,
      ]
      for (const person of [removed, outsider, null]) {
        for (const [method, path, body] of attempts) {
          const [real, absent] = yield* Effect.all(
            [
              app.request(person, method, `${circle}${path}`, body),
              app.request(person, method, `${missing}${path}`, body),
            ],
            { concurrency: 1 },
          )
          assert.deepStrictEqual(real, absent, `${person?.name} ${method} ${path}`)
          assert.oneOf(real.status, [401, 404])
        }
      }
    }),
  )

  it.effect('nothing public says that a private circle exists', () =>
    Effect.gen(function* () {
      const { app, circle, member, owner, publicCircle, publicThread, removed, subject } =
        yield* makeWorld('public')
      // Pointing a public vote or reply at the private circle must not work either.
      const vote = yield* app.request(member, 'PUT', `${publicCircle}/vote`, {
        subject,
        direction: 'up',
      })
      const reply = yield* app.request(member, 'POST', `${publicThread}/comments`, {
        text: 'Hello',
        replyTo: subject,
        thread: yield* app.uriOf(null, publicThread),
      })
      assert.deepStrictEqual([vote.status, reply.status], [404, 404])

      const key = circle.split('/').at(-1) ?? ''
      for (const person of [owner, member, removed]) {
        const records = yield* app.publicRecords(person)
        assert.notInclude(records, secret)
        assert.notInclude(records, 'at:space')
        assert.notInclude(records, key)
      }
      assert.include(yield* app.publicRecords(owner), 'Open garden')
    }),
  )

  it.effect("only a circle's owner hides something, and only they still see it", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld('hide')
      const { app, circle, detail, member, outsider, owner, privateThread, removed } = world
      yield* app.request(owner, 'DELETE', `${circle}/members/${removed.name}`)
      const { comments, thread } = yield* detail(member, privateThread)
      const comment = comments[0] ?? assert.fail('The thread has a comment')
      const decide = (as: Person | null, subject: string | undefined, action: string) =>
        app.request(as, 'PUT', `${privateThread}/moderation`, { subject, action })
      const answers = yield* Effect.forEach(
        [member, removed, outsider, null],
        (person) => decide(person, comment.uri, 'hide'),
        { concurrency: 1 },
      )
      assert.deepStrictEqual(
        answers.map(({ status }) => status),
        [403, 404, 404, 401],
      )
      assert.include((yield* detail(member, privateThread)).comments[0]?.text, secret)

      yield* decide(owner, comment.uri, 'hide').pipe(Effect.flatMap(ok))
      const forMember = yield* detail(member, privateThread)
      assert.strictEqual(forMember.thread.comments, 0)
      assert.deepInclude(forMember.comments[0], { text: '', isHidden: true, author: null })
      const page = yield* app.request(
        member,
        'GET',
        privateThread.replace('/api/circles', '/c').replace('/threads/', '/t/'),
      )
      assert.include(page.body, 'Hidden by the circle’s owner')
      assert.notInclude(page.body, comment.text)
      // The URI says who wrote it.
      assert.notInclude(page.body, comment.uri)
      assert.notStrictEqual(forMember.comments[0]?.uri, comment.uri)
      const forOwner = yield* detail(owner, privateThread)
      assert.deepInclude(forOwner.comments[0], { text: comment.text, isHidden: true })
      // Nobody can add to what is hidden.
      const reply = { text: 'Hello', replyTo: comment.uri, thread: thread.uri }
      const vote = { subject: comment.uri, direction: 'up' }
      for (const person of [owner, member]) {
        const replied = yield* app.request(person, 'POST', `${privateThread}/comments`, reply)
        const voted = yield* app.request(person, 'PUT', `${circle}/vote`, vote)
        assert.deepStrictEqual([replied.status, voted.status], [404, 404])
      }
      yield* decide(owner, comment.uri, 'unhide').pipe(Effect.flatMap(ok))
      assert.include((yield* detail(member, privateThread)).comments[0]?.text, secret)

      yield* decide(owner, thread.uri, 'hide').pipe(Effect.flatMap(ok))
      const title = `${secret} plans`
      for (const path of [`${circle}/threads`, ...followedFeed, privateThread]) {
        const { body, status } = yield* app.request(member, 'GET', path)
        assert.strictEqual(status, 200, path)
        assert.notInclude(body, title, path)
      }
      assert.isEmpty((yield* detail(member, privateThread)).comments)
      assert.include((yield* app.request(owner, 'GET', `${circle}/threads`)).body, title)
      yield* decide(owner, thread.uri, 'unhide').pipe(Effect.flatMap(ok))
      assert.include((yield* app.request(member, 'GET', `${circle}/threads`)).body, title)
      assert.notInclude(yield* app.publicRecords(owner), 'at:space')
    }),
  )

  it.effect('an owner locks and pins threads, in their own circles only', () =>
    Effect.gen(function* () {
      const { app, detail, member, outsider, owner, publicCircle, publicThread, thread } =
        yield* makeWorld('lock')
      const newer = yield* thread(outsider, publicCircle, 'Beans')
      const { thread: tomatoes } = yield* detail(null, publicThread)
      const decide = (action: string, subject = tomatoes.uri) =>
        app.request(owner, 'PUT', `${publicThread}/moderation`, { subject, action })
      const comment = (as: Person) =>
        app.request(as, 'POST', `${publicThread}/comments`, {
          text: `From ${as.name}`,
          replyTo: null,
          thread: tomatoes.uri,
        })
      yield* decide('lock').pipe(Effect.flatMap(ok))
      assert.deepStrictEqual(
        [(yield* comment(member)).status, (yield* comment(owner)).status],
        [403, 200],
      )
      const [answer] = (yield* detail(null, publicThread)).comments
      assert.strictEqual((yield* decide('pin', answer?.uri)).status, 404)
      const beans = yield* app.uriOf(null, newer)
      assert.strictEqual((yield* decide('hide', beans)).status, 404)
      yield* decide('unlock').pipe(Effect.flatMap(ok))
      yield* comment(member).pipe(Effect.flatMap(ok))

      const titles = (sort: string) =>
        app
          .request(null, 'GET', `${publicCircle}/threads?sort=${sort}`)
          .pipe(
            Effect.map(({ body }) =>
              [...body.matchAll(/"title":"([^"]+)"/g)].map(([, title]) => title),
            ),
          )
      assert.deepStrictEqual(yield* titles('new'), ['Beans', 'Tomatoes'])
      yield* decide('pin').pipe(Effect.flatMap(ok))
      assert.deepStrictEqual(yield* titles('new'), ['Tomatoes', 'Beans'])
      yield* decide('unpin').pipe(Effect.flatMap(ok))
      assert.deepStrictEqual(yield* titles('new'), ['Beans', 'Tomatoes'])

      // What someone else says about a circle that isn't theirs means nothing,
      // and a decision can have an end.
      const write = (person: Person, fields: Record<string, string>) =>
        Effect.promise(() =>
          person.client.createRecord({
            $type: garden.override.$type,
            subject: tomatoes.uri,
            action: 'hide',
            createdAt: '2026-12-01T09:00:00.000Z',
            ...fields,
          }),
        )
      yield* write(member, {})
      yield* write(owner, { until: '2026-12-01T10:00:00.000Z' })
      // Something later has arrived, so those have too.
      const last = { text: 'Last', replyTo: null, thread: tomatoes.uri }
      for (const person of [member, owner]) {
        yield* app
          .request(person, 'POST', `${publicThread}/comments`, last)
          .pipe(Effect.flatMap(ok))
      }
      assert.include(yield* titles('new'), 'Tomatoes')

      // Another app can hide the opening post by itself. Its date is the one that
      // counts, whatever else the record says. The owner gets the post back here.
      const { body } = yield* Effect.promise(() =>
        member.client.listRecords(garden.post.$type, { limit: 100 }),
      )
      const opening =
        body.records.find(({ value }) => value['textContent'] === tomatoes.text)?.uri ??
        assert.fail('The thread has an opening post')
      const subject = { subject: opening }
      yield* write(owner, {
        ...subject,
        createdAt: '2026-12-01T11:00:00.000Z',
        publishedAt: '2026-12-01T01:00:00.000Z',
      })
      yield* write(owner, { ...subject, action: 'unhide', createdAt: '2026-12-01T10:00:00.000Z' })
      yield* app.request(owner, 'POST', `${publicThread}/comments`, last).pipe(Effect.flatMap(ok))
      const seenBy = (person: Person) =>
        detail(person, publicThread).pipe(
          Effect.map(({ thread }) => [thread.text, thread.hiddenOpening]),
        )
      assert.deepStrictEqual(yield* seenBy(member), [null, null])
      assert.deepStrictEqual(yield* seenBy(owner), [tomatoes.text, opening])
      const { body: page } = yield* app.request(
        owner,
        'GET',
        publicThread.replace('/api/circles', '/c').replace('/threads/', '/t/'),
      )
      assert.include(page, '>Restore<span class="sr-only"> the opening post</span>')
      yield* decide('unhide', opening).pipe(Effect.flatMap(ok))
      assert.deepStrictEqual(yield* seenBy(member), [tomatoes.text, null])
    }),
  )

  it.effect('a vote only touches votes in its own circle', () =>
    Effect.gen(function* () {
      const { app, circle, detail, member, publicCircle, publicThread, thread } =
        yield* makeWorld('votes')
      const other = yield* thread(member, publicCircle, 'Beans')
      const [tomatoes, beans] = yield* Effect.all(
        [detail(member, publicThread), detail(member, other)],
        { concurrency: 2 },
      )
      const vote = (subject: string) =>
        app
          .request(member, 'PUT', `${publicCircle}/vote`, { subject, direction: 'up' })
          .pipe(Effect.flatMap(ok))
      yield* vote(beans.thread.uri)
      // Another app may write a private vote about something public. This one
      // has the key of the public vote on something else.
      yield* app.writePrivateVote(member, circle, {
        subject: tomatoes.thread.uri,
        rkeyOfPublicVoteOn: beans.thread.uri,
      })
      yield* vote(tomatoes.thread.uri)
      const after = yield* detail(member, other)
      assert.strictEqual(after.thread.vote, 'up')
    }),
  )

  it.effect("a removed member's records and votes leave the circle", () =>
    Effect.gen(function* () {
      const { app, circle, detail, member, owner, privateThread, removed, removedThread } =
        yield* makeWorld('leave')
      const before = yield* detail(member, privateThread)
      assert.deepStrictEqual([before.thread.score, before.thread.comments], [3, 2])
      yield* app.request(owner, 'DELETE', `${circle}/members/${removed.name}`)
      const after = yield* detail(member, privateThread)
      assert.deepStrictEqual([after.thread.score, after.thread.comments], [2, 1])
      const gone = yield* app.request(member, 'GET', removedThread)
      assert.strictEqual(gone.status, 404)
    }),
  )

  it.effect('reads that overlap a removal cannot bring anything back', () =>
    Effect.gen(function* () {
      const { app, circle, detail, member, owner, privateThread, removed } =
        yield* makeWorld('race')
      const readers = Effect.forEach(
        Array.from({ length: 30 }, (_, index) => (index % 2 === 0 ? removed : member)),
        (person) => app.request(person, 'GET', privateThread),
        { concurrency: 10, discard: true },
      )
      yield* Effect.all(
        [readers, app.request(owner, 'DELETE', `${circle}/members/${removed.name}`)],
        { concurrency: 'unbounded' },
      )
      const denied = yield* app.request(removed, 'GET', privateThread)
      assert.strictEqual(denied.status, 404)
      const { comments, thread } = yield* detail(member, privateThread)
      assert.strictEqual(thread.score, 2)
      assert.isFalse(comments.some(({ text }) => text.includes(removed.name)))
    }),
  )

  it.effect('a removal in the middle of a read wins', () =>
    Effect.gen(function* () {
      const { app, circle, member, owner, removed, uri } = yield* makeWorld('late')
      const access = yield* Access
      const index = yield* Index
      const later = 'written after the removal'
      // Between the space host's yes and the read, the viewer is removed, and
      // someone else's visit brings something new into the index.
      const interfere = yield* Effect.cached(
        Effect.gen(function* () {
          yield* app.request(owner, 'DELETE', `${circle}/members/${removed.name}`)
          const post = { title: later, text: later, circle: uri }
          yield* app.request(member, 'POST', `${circle}/threads`, post).pipe(Effect.flatMap(ok))
        }),
      )
      const threads = (visibility: Visibility) =>
        interfere.pipe(
          Effect.andThen(index.threads(visibility, { sort: 'new', page: 1 })),
          Effect.map((page) => page.threads.map(({ title }) => title)),
        )
      const feed = yield* access.all(removed, threads)
      assert.notInclude(feed, later)
      assert.isFalse(feed.some((title) => title.includes(secret)))
    }),
  )

  it.effect('what is written for one circle never lands in another at its address', () =>
    Effect.gen(function* () {
      const { app, circle, member, owner, privateThread, publicCircle, subject, ...world } =
        yield* makeWorld('double')
      const key = circle.split('/').at(-1) ?? ''
      const post = { title: secret, text: secret, circle: world.uri }
      const elsewhere = yield* app.request(member, 'POST', `${publicCircle}/threads`, post)
      assert.strictEqual(elsewhere.status, 404)
      // This app never does that, but the owner can with another one.
      yield* Effect.promise(() =>
        owner.client.createRecord(
          { $type: garden.group.$type, name: 'Double', url: 'https://example.test/' },
          key,
        ),
      )
      yield* app.eventually(null, circle, ({ status }) => status === 200)

      assert.strictEqual(
        (yield* app.request(member, 'POST', `${circle}/threads`, post)).status,
        404,
      )
      const comment = { text: secret, replyTo: null, thread: subject }
      const answer = yield* app.request(member, 'POST', `${privateThread}/comments`, comment)
      assert.strictEqual(answer.status, 404)
      const joining = yield* app.request(member, 'PUT', world.subscription)
      assert.strictEqual(joining.status, 404)
      const published = yield* app.publicRecords(member)
      assert.notInclude(published, secret)
      assert.notInclude(published, key)
      assert.notInclude(yield* app.publicRecords(owner), secret)
    }),
  )

  it.effect('someone added with another app sees the circle after its owner comes by', () =>
    Effect.gen(function* () {
      const { app, circle, outsider, owner } = yield* makeWorld('invited')
      const key = circle.split('/').at(-1) ?? ''
      yield* app.request(owner, 'GET', circle)
      yield* Effect.promise(async () => {
        const manager = await SpaceManager.open(
          owner.client.agent,
          SpaceRef.parse(spaceUri(owner.did, key)),
          { policies: [MemberspacePolicyManager] },
        )
        await manager.putMembers([{ did: outsider.did, read: true, write: true }])
      })
      yield* app.request(owner, 'GET', circle)
      const { body } = yield* app.request(outsider, 'GET', '/api/circles')
      assert.include(body, secret)
    }),
  )

  it.effect('adding someone by handle means whoever has the handle now', () =>
    Effect.gen(function* () {
      const { app, circle, outsider, owner } = yield* makeWorld('moved')
      const sql = yield* SqlClient.SqlClient
      const heir = yield* app.person('moved-heir')
      // The handle was the outsider's before, and the index missed the change.
      yield* sql`UPDATE actor SET handle = NULL WHERE did = ${heir.did}`
      yield* sql`UPDATE actor SET handle = ${heir.name} WHERE did = ${outsider.did}`
      yield* app.request(owner, 'PUT', `${circle}/members/${heir.name}`).pipe(Effect.flatMap(ok))
      assert.strictEqual((yield* app.request(outsider, 'GET', circle)).status, 404)
      assert.strictEqual((yield* app.request(heir, 'GET', circle)).status, 200)
      const members = yield* app.request(owner, 'GET', `${circle}/members`)
      assert.include(members.body, heir.name)
    }),
  )

  it.effect('an address that names another host does not make the server ask it', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const viewer = yield* app.person('curious')
      const other = Context.get(yield* Layer.build(NodeHttpServer.layerTest), HttpServer.HttpServer)
      let requests = 0
      yield* other.serve(
        Effect.sync(() => {
          requests++
          return HttpServerResponse.empty({ status: 404 })
        }),
      )
      const { port } = new URL(HttpServer.formatAddress(other.address))
      const did = `did:web:localhost%3A${port}`
      for (const person of [viewer, null]) {
        const { status } = yield* app.request(
          person,
          'GET',
          `/api/circles/${encodeURIComponent(did)}/3zzzzzzzzzz22`,
        )
        assert.strictEqual(status, 404)
      }
      assert.strictEqual(requests, 0)
    }),
  )

  it.effect('answers the router makes itself are not kept either', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      for (const path of ['/api/nothing', '/api/feed?scope=nothing']) {
        const { headers, status } = yield* app.request(null, 'GET', path)
        assert.isAtLeast(status, 400)
        assert.strictEqual(headers['cache-control'], 'private, no-store', path)
      }
    }),
  )

  it.effect('only the owner manages members, and only pages of this app can write', () =>
    Effect.gen(function* () {
      const { app, circle, member, outsider, publicCircle, owner } = yield* makeWorld('manage')
      const path = `${circle}/members/${outsider.name}`
      assert.strictEqual((yield* app.request(member, 'PUT', path)).status, 403)
      assert.strictEqual((yield* app.request(outsider, 'PUT', path)).status, 404)
      assert.strictEqual((yield* app.request(null, 'PUT', path)).status, 401)
      // A public circle has no member list to manage.
      const open = yield* app.request(owner, 'PUT', `${publicCircle}/members/${member.name}`)
      assert.strictEqual(open.status, 403)
      const unknown = yield* app.request(owner, 'PUT', `${circle}/members/nobody.test`)
      assert.strictEqual(unknown.status, 422)
      const forged = yield* app.request(owner, 'PUT', path, undefined, 'https://evil.example')
      assert.strictEqual(forged.status, 403)
      assert.strictEqual((yield* app.request(outsider, 'GET', circle)).status, 404)
    }),
  )
})

/** The member list is the one read that needs a sign-in even for a public circle. */
const expectedStatus = (path: string, person: Person | null) =>
  path.endsWith('/members') && person === null ? 401 : 404
