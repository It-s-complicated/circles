import { assert, layer } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { type Person, TestApp } from './support/TestApp.ts'

const secret = 'Midnight swim'

const makeWorld = Effect.fnUntraced(function* () {
  const app = yield* TestApp
  const [owner, member, removed, outsider] = yield* Effect.all(
    [
      app.person('page-owner'),
      app.person('page-member'),
      app.person('page-removed'),
      app.person('page-outsider'),
    ],
    { concurrency: 4 },
  )
  const { key } = yield* app
    .request(owner, 'POST', '/api/circles', { name: secret, description: '', isPrivate: true })
    .pipe(
      Effect.flatMap(({ body }) =>
        Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ key: Schema.String })))(body),
      ),
    )
  const circle = `${owner.name}/${key}`
  for (const { name } of [member, removed]) {
    yield* app.request(owner, 'PUT', `/api/circles/${circle}/members/${name}`)
  }
  const uri = yield* app.uriOf(owner, `/api/circles/${circle}`)
  const { body } = yield* app.request(owner, 'POST', `/api/circles/${circle}/threads`, {
    title: `${secret} on Friday`,
    text: `${secret} means a towel`,
    circle: uri,
  })
  const { rkey } = yield* Schema.decodeEffect(
    Schema.fromJsonString(Schema.Struct({ rkey: Schema.String })),
  )(body)
  const threadPath = `/api/circles/${circle}/threads/${owner.name}/${rkey}`
  const threadUri = yield* app.uriOf(owner, threadPath)
  for (const person of [owner, member]) {
    yield* app.request(person, 'POST', `${threadPath}/comments`, {
      text: `${secret} is what ${person.name} wants`,
      replyTo: null,
      thread: threadUri,
    })
  }
  for (const person of [member, removed]) {
    yield* app.request(
      person,
      'PUT',
      `/api/circles/${circle}/subscription?circle=${encodeURIComponent(uri)}`,
    )
  }
  return {
    app,
    owner,
    member,
    removed,
    outsider,
    circle,
    thread: `${circle}/t/${owner.name}/${rkey}`,
  }
})

/** Without what differs between any two renders: the nonce and when queries were answered. */
const stable = (html: string) => html.replaceAll(/nonce="[^"]*"/g, '').replaceAll(/,\d{13}\]/g, ']')

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('pages', (it) => {
  it.effect('a rendered page holds what its viewer may read, also when many load at once', () =>
    Effect.gen(function* () {
      const { app, circle, member, outsider, owner, removed, thread } = yield* makeWorld()
      yield* app.request(owner, 'DELETE', `/api/circles/${circle}/members/${removed.name}`)

      const shared = ['/', '/public', '/public?sort=top', '/circles']
      const own = [`/c/${circle}`, `/c/${circle}?sort=top`, `/c/${thread}`]
      const viewers: ReadonlyArray<Person | null> = [owner, outsider, member, null, removed]
      yield* Effect.forEach(
        [...shared, ...own, `/c/${circle}/members`, `/c/${circle}/new`].flatMap((path) =>
          viewers.map((viewer) => ({ path, viewer })),
        ),
        Effect.fnUntraced(function* ({ path, viewer }) {
          const label = `${viewer?.name ?? 'signed out'} ${path}`
          const page = yield* app.request(viewer, 'GET', path)
          assert.strictEqual(page.headers['cache-control'], 'private, no-store', label)
          if (viewer === owner || viewer === member) {
            assert.strictEqual(page.status, 200, label)
            // Every page lists the viewer's circles in the menu.
            assert.include(page.body, secret, label)
          } else {
            assert.notInclude(page.body, secret, label)
            if (own.includes(path)) assert.strictEqual(page.status, 404, label)
            if (shared.includes(path)) assert.notInclude(page.body, circle, label)
          }
        }),
        // All of them at once can take longer than a page waits for its data on a
        // busy machine. It is sent without it then, and with status 200.
        { concurrency: 15, discard: true },
      )
    }),
  )

  it.effect('the parts of a page are all there', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const owner = yield* app.signIn('page-owner')
      const { key } = yield* app.findCircle(owner, secret)
      const circle = `/c/${owner.name}/${key}`
      const { body: list } = yield* app.request(owner, 'GET', circle)
      const thread = /href="([^"]+\/t\/[^"#]+)"/.exec(list)?.[1] ?? ''
      // A part that fails to render is left out, and the rest of the page isn't.
      for (const [path, parts] of [
        [
          thread,
          [
            'Add a comment',
            'is what page-owner.test wants',
            'is what page-member.test wants',
            ...['Pin', 'Lock', 'Hide'].map(
              (action) => `>${action}<span class="sr-only"> this thread</span>`,
            ),
            '>Hide<span class="sr-only"> the comment by page-member.test</span>',
          ],
        ],
        ...[circle, thread].map(
          (path) => [path, ['Just now<', '<span class="time-exact">']] as const,
        ),
        [
          `${thread}?sort=old`,
          [
            'sort=new#comments"',
            'aria-current="true" class="pill">Old',
            'is what page-member.test wants',
          ],
        ],
        [`${circle}/members`, ['Add someone', 'Remove page-member.test']],
        [`${circle}/new`, ['Title', 'Post the thread']],
        [circle, [' followers, run by ', 'Unfollow', 'Only people you add can see this circle']],
        ['/public', ['From every public circle']],
        ['/circles', ['Following']],
        ['/solid-and-effect', ['Solid and Effect</h1>', '181 kB</td>', 'Which one, then?</h2>']],
        ['/new', ['What is it about?', 'Only people you add', 'You can’t change this later']],
      ] as const) {
        const { body } = yield* app.request(owner, 'GET', path)
        for (const part of parts) assert.include(body.split('id="state"')[0] ?? '', part, path)
      }
    }),
  )

  it.effect('a page names what is public, and only its kind when it is private', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const owner = yield* app.signIn('page-owner')
      const { key } = yield* app.findCircle(owner, secret)
      const circle = `/c/${owner.name}/${key}`
      const headOf = (path: string) =>
        app
          .request(owner, 'GET', path)
          .pipe(Effect.map(({ body }) => body.split('</head>')[0] ?? ''))
      const { body } = yield* app.request(owner, 'GET', circle)
      const thread = /href="([^"]+\/t\/[^"#]+)"/.exec(body)?.[1] ?? ''
      for (const [path, title] of [
        [circle, 'Circle'],
        [`${circle}/members`, 'Members'],
        [`${circle}/new`, 'New thread'],
        [thread, 'Thread'],
      ] as const) {
        const head = yield* headOf(path)
        assert.include(head, `>${title} · Circles</title>`)
        assert.notInclude(head, secret, path)
        assert.notInclude(head, 'og:title', path)
      }

      const open = { name: 'Open water', description: 'Bring a towel', isPrivate: false }
      const made = yield* app.request(owner, 'POST', '/api/circles', open)
      const ref = yield* Schema.decodeEffect(
        Schema.fromJsonString(Schema.Struct({ key: Schema.String })),
      )(made.body)
      const head = yield* headOf(`/c/${owner.name}/${ref.key}`)
      assert.include(head, '>Open water · Circles</title>')
      assert.match(head, /property="og:title" content="Open water"/)
      assert.match(head, /property="og:description" content="Bring a towel"/)
    }),
  )

  it.effect('a private circle and one that never existed give the same page', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const [owner, outsider] = yield* Effect.all(
        [app.signIn('page-owner'), app.signIn('page-outsider')],
        { concurrency: 2 },
      )
      const { key } = yield* app.findCircle(owner, secret)
      const invented = '3zzzzzzzzzz22'
      for (const viewer of [outsider, null]) {
        for (const page of ['', '/new', '/members', `/t/${owner.name}/${invented}`]) {
          const load = (circle: string) =>
            app.request(viewer, 'GET', `/c/${owner.name}/${circle}${page}`)
          const hidden = yield* load(key)
          const missing = yield* load(invented)
          assert.strictEqual(hidden.status, missing.status)
          assert.strictEqual(stable(hidden.body).replaceAll(key, invented), stable(missing.body))
        }
      }
    }),
  )
})
