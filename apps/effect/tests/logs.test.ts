import { MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { assert, layer, vi } from '@effect/vitest'
import { Effect } from 'effect'
import { HttpClientRequest, HttpClientResponse } from 'effect/http'
import { SqlClient } from 'effect/sql'
import { attempt, Atproto, spaceUri } from '#server/Atproto'
import { logFailure } from '#server/Logs'
import { printedBy } from './support/printedBy.ts'
import { TestApp } from './support/TestApp.ts'

const makeCircle = Effect.fnUntraced(function* (name: string) {
  const app = yield* TestApp
  const owner = yield* app.person(name)
  yield* app.request(owner, 'POST', '/api/circles', { name, description: '', isPrivate: true })
  const { key } = yield* app.findCircle(owner, name)
  return { app, owner, key, path: `/api/circles/${owner.name}/${key}` }
})

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('logs', (it) => {
  it.effect('requests are not logged, answered or refused', () =>
    Effect.gen(function* () {
      const { app, owner, path } = yield* makeCircle('log-quiet')
      const printed = yield* printedBy(
        Effect.gen(function* () {
          for (const [method, to, status] of [
            ['GET', path, 200],
            ['GET', path.replace('/api/circles/', '/c/'), 200],
            ['POST', `${path}/threads`, 400],
            ['PUT', `${path}/nowhere`, 404],
          ] as const) {
            const answer = yield* app.request(owner, method, to, method === 'GET' ? undefined : {})
            assert.strictEqual(answer.status, status, to)
          }
        }),
      )
      assert.strictEqual(printed, '')
    }),
  )

  it.effect('a request that fails unexpectedly says what and where, but not which circle', () =>
    Effect.gen(function* () {
      const { app, key, owner, path } = yield* makeCircle('log-broken')
      const sql = yield* SqlClient.SqlClient
      const circle = yield* app.uriOf(owner, path)
      yield* sql`CREATE TRIGGER break_records BEFORE INSERT ON record
        BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`
      // Reading brings in what was just written, and that can't be stored.
      const printed = yield* printedBy(
        app
          .request(owner, 'POST', `${path}/threads`, { title: 'Lost', text: 'Lost', circle })
          .pipe(Effect.tap(({ status }) => Effect.sync(() => assert.strictEqual(status, 500)))),
      )
      yield* sql`DROP TRIGGER break_records`
      assert.match(printed, /A request failed: .*SqlError.* at \w+\.ts:\d+:\d+/)
      assert.notInclude(printed, key)
    }),
  )

  it.effect('a PDS that does not answer is in the logs, the circle asked about is not', () =>
    Effect.gen(function* () {
      const { app, owner } = yield* makeCircle('log-offline')
      // The app would know about the circle that was just made without asking.
      const key = '3zzzzzzzzzzz2'
      const path = `/api/circles/${owner.name}/${key}`
      const offline = vi
        .spyOn(owner.client.agent, 'fetchHandler')
        .mockRejectedValue(new Error(`No answer about ${path}`))
      const printed = yield* printedBy(
        app
          .request(owner, 'GET', path)
          .pipe(Effect.tap(({ status }) => Effect.sync(() => assert.strictEqual(status, 502)))),
      )
      offline.mockRestore()
      assert.include(printed, 'A private circle could not be checked: AtprotoError < ')
      assert.include(printed, 'A request was answered with 502')
      assert.notInclude(printed, key)
    }),
  )

  it.effect('a component that throws is named, but not what it shows', () =>
    Effect.gen(function* () {
      const { app, key, owner, path } = yield* makeCircle('log-component')
      const circle = yield* app.uriOf(owner, path)
      yield* app.request(owner, 'POST', `${path}/threads`, { title: 'Late', text: 'Late', circle })
      // `TimeAgo` needs this, and its key on this page is the thread's address.
      const broken = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function () {
        throw new Error(`No time for ${circle}`)
      })
      const printed = yield* printedBy(
        app.request(owner, 'GET', path.replace('/api/circles/', '/c/')),
      )
      broken.mockRestore()
      assert.match(printed, /\/CirclePage\/TimeAgo failed in view: Error at [\w.]+\.ts:\d+:\d+/)
      assert.notInclude(printed, 'No time for')
      assert.notInclude(printed, key)
    }),
  )

  it.effect('a failure at the PDS says which one, but not in which circle', () =>
    Effect.gen(function* () {
      const { app, key, owner } = yield* makeCircle('log-refused')
      const outsider = yield* app.person('log-outsider')
      const atproto = yield* Atproto
      const uri = spaceUri(owner.did, key)
      const failures = [
        // Its message has the address in it.
        attempt<unknown>((signal) =>
          SpaceManager.open(outsider.client.agent, SpaceRef.parse(uri), {
            policies: [MemberspacePolicyManager],
            signal,
          }),
        ),
        attempt<unknown>((signal) => atproto.openSpace(outsider.client, uri).authorize({ signal })),
      ]
      const printed = yield* printedBy(
        Effect.forEach(
          failures,
          (failure) => failure.pipe(Effect.catch((error) => logFailure('Refused', error))),
          { concurrency: 1 },
        ),
      )
      assert.include(printed, 'Refused: AtprotoError < TypeError')
      assert.include(
        printed,
        'Refused: AtprotoError SpaceNotFound < XrpcResponseError SpaceNotFound com.atproto.space.authorizeSpaceSync',
      )
      assert.notInclude(printed, key)
    }),
  )

  it.effect('a refused request says with which status, but not what was answered', () =>
    Effect.gen(function* () {
      const answer = HttpClientResponse.fromWeb(
        HttpClientRequest.get('http://localhost/secret'),
        new Response('secret', { status: 503 }),
      )
      const printed = yield* printedBy(
        HttpClientResponse.filterStatusOk(answer).pipe(
          Effect.catch((error) => logFailure('Refused', error)),
        ),
      )
      assert.include(printed, 'Refused: HttpClientError StatusCodeError 503')
      assert.notInclude(printed, 'secret')
    }),
  )
})
