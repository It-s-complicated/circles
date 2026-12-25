import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { assert, layer } from '@effect/vitest'
import { Clock, Effect, Schedule, Schema } from 'effect'
import { afterAll, vi } from 'vitest'
import { spaceUri } from '#server/Atproto'
import { type Person, TestApp } from './support/TestApp.ts'

/** How often the app asked a space host for access. It takes `fetch` when it starts. */
let questions = 0
const originalFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  if (url.includes('authorizeSpaceSync')) questions++
  return originalFetch(input, init)
}

const Ref = Schema.fromJsonString(Schema.Struct({ owner: Schema.String, key: Schema.String }))

/** A private circle with a member who never wrote anything in it. */
const makeCircle = Effect.fn('makeCircle')(function* (prefix: string) {
  const app = yield* TestApp
  const [owner, member, outsider] = yield* Effect.all(
    [
      app.person(`${prefix}-owner`),
      app.person(`${prefix}-member`),
      app.person(`${prefix}-outsider`),
    ],
    { concurrency: 3 },
  )
  const create = Effect.fnUntraced(function* (name: string) {
    const payload = { name, description: '', isPrivate: true }
    const { body } = yield* app.request(owner, 'POST', '/api/circles', payload)
    const ref = yield* Schema.decodeEffect(Ref)(body)
    return `/api/circles/${ref.owner}/${ref.key}`
  })
  const name = `${prefix} moonflower`
  const circle = yield* create(name)
  const space = spaceUri(owner.did, circle.split('/').at(-1) ?? '')

  /** Changes the member list on the PDS, as another app would. */
  const inAnotherApp = (change: 'add' | 'remove', { did }: Person) =>
    Effect.promise(async () => {
      const manager = await SpaceManager.open(owner.client.agent, SpaceRef.parse(space), {
        policies: [MemberspacePolicyManager],
      })
      if (change === 'add') await manager.putMembers([{ did, read: true, write: true }])
      else await manager.removeMembers([did])
    })
  yield* inAnotherApp('add', member)

  const status = (as: Person, path = circle) =>
    app.request(as, 'GET', path).pipe(Effect.map((answer) => answer.status))
  /** News takes a few milliseconds. */
  const becomes = (as: Person, expected: number) =>
    status(as).pipe(
      Effect.repeat({
        until: (found) => found === expected,
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('2 seconds'),
    )
  return {
    app,
    becomes,
    circle,
    create,
    inAnotherApp,
    member,
    name,
    outsider,
    owner,
    space,
    status,
  }
})

const asked = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const before = questions
    yield* run
    return questions - before
  })

/** Repeats something until all news has arrived and it needs no more questions. */
const settle = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  asked(Effect.andThen(run, Effect.andThen(Effect.sleep('100 millis'), run))).pipe(
    Effect.repeat({ until: (count) => count === 0 }),
    Effect.timeout('2 seconds'),
  )

const later = (minutes: number) =>
  Clock.currentTimeMillis.pipe(
    Effect.map((now) => vi.useFakeTimers({ toFake: ['Date'], now: now + minutes * 60_000 })),
  )
afterAll(() => {
  vi.useRealTimers()
})

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('updates', (it) => {
  it.effect('the copy of the member list answers while nothing changes', () =>
    Effect.gen(function* () {
      const { app, circle, member, name, outsider, owner, status } = yield* makeCircle('copy')
      yield* settle(Effect.andThen(status(owner), status(member)))
      for (const person of [owner, member]) {
        const paths = [circle, `${circle}/threads`, '/api/session', '/api/circles', '/api/feed']
        for (const path of paths) {
          assert.strictEqual(yield* asked(app.request(person, 'GET', path)), 0, path)
        }
        const { body } = yield* app.request(person, 'GET', '/api/circles')
        assert.include(body, name)
      }
      // A no always comes from the host, so that nobody learns that there is one.
      const unknown = circle.replace(/[^/]+$/, '3zzzzzzzzzzz2')
      for (const path of [circle, unknown]) {
        assert.strictEqual(yield* asked(status(outsider, path)), 1)
        assert.strictEqual(yield* status(outsider, path), 404)
      }
    }),
  )

  it.effect('changes in another app arrive, also after someone was refused', () =>
    Effect.gen(function* () {
      const { app, becomes, inAnotherApp, member, name, outsider, owner, status } =
        yield* makeCircle('news')
      yield* status(owner)
      assert.strictEqual(yield* status(member), 200)
      assert.strictEqual(yield* status(outsider), 404)
      yield* inAnotherApp('remove', member)
      yield* becomes(member, 404)
      yield* inAnotherApp('add', outsider)
      // Whoever opens the circle first brings the list, which leads the others there.
      yield* status(owner).pipe(
        Effect.andThen(app.request(outsider, 'GET', '/api/circles')),
        Effect.repeat({
          until: ({ body }) => body.includes(name),
          schedule: Schedule.spaced('20 millis'),
        }),
        Effect.timeout('2 seconds'),
      )
    }),
  )

  it.effect('only the space host brings news, and strangers all get one answer', () =>
    Effect.gen(function* () {
      const { app, owner, space, status } = yield* makeCircle('forged')
      yield* settle(status(owner))
      const token = `${owner.did} guessed`
      const update = { $type: 'com.atproto.space.notifySpaceUpdate#spaceDeleted' }
      const answers = yield* Effect.forEach(
        [space, spaceUri(owner.did, '3zzzzzzzzzzz2'), 'nonsense'].flatMap((place) => [
          ['confirmRegistration', { space: place, token, challenge: 'x' }] as const,
          ['notifySpaceUpdate', { space: place, token, update }] as const,
        ]),
        ([method, body]) => app.request(null, 'POST', `/xrpc/com.atproto.space.${method}`, body),
        { concurrency: 1 },
      )
      assert.deepStrictEqual(
        [...new Set(answers.map(({ body, status }) => `${status} ${body}`))],
        ['400 {"error":"InvalidRequest"}'],
      )
      assert.strictEqual(yield* asked(status(owner)), 0)
    }),
  )

  // From here on, the PDS refuses what seems to come from the past.
  it.effect('everyone has to ask for themselves again, however often others visit', () =>
    Effect.gen(function* () {
      const { member, owner, status } = yield* makeCircle('own')
      yield* settle(Effect.andThen(status(owner), status(member)))
      yield* later(10)
      yield* settle(status(owner))
      assert.strictEqual(yield* asked(status(member)), 1)
      assert.strictEqual(yield* asked(status(member)), 0)
    }),
  )

  it.effect('lost news is ten minutes old at most', () =>
    Effect.gen(function* () {
      const { app, create, inAnotherApp, member, owner, status } = yield* makeCircle('lost')
      yield* settle(Effect.andThen(status(owner), status(member)))
      yield* later(8)
      assert.strictEqual(yield* asked(status(member)), 0)
      yield* app.setReachable(false)
      yield* inAnotherApp('remove', member)
      yield* later(2)
      assert.strictEqual(yield* status(member), 404)
      assert.strictEqual(yield* status(owner), 200)

      // The PDS doesn't accept a registration for a circle it can't confirm.
      const unheard = yield* create('Out of reach')
      yield* status(owner, unheard)
      assert.strictEqual(yield* asked(status(owner, unheard)), 1)
      yield* app.setReachable(true)
      yield* later(10)
      yield* status(owner, unheard)
      assert.strictEqual(yield* asked(status(owner, unheard)), 0)
    }),
  )
})
