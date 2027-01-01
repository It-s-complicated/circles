import { assert, layer, vi } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { SqlClient } from 'effect/sql'
import { printedBy, printedSoFar } from './support/printedBy.ts'
import { type Person, TestApp } from './support/TestApp.ts'

const Ref = Schema.fromJsonString(Schema.Struct({ owner: Schema.String, key: Schema.String }))

const createCircle = Effect.fnUntraced(function* (owner: Person, name: string) {
  const app = yield* TestApp
  const payload = { name, description: '', isPrivate: false }
  const { body } = yield* app.request(owner, 'POST', '/api/circles', payload)
  const ref = yield* Schema.decodeEffect(Ref)(body)
  return `/api/circles/${ref.owner}/${ref.key}`
})

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('public sync', (it) => {
  it.effect('a record that could not be indexed comes back', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const sql = yield* SqlClient.SqlClient
      const ana = yield* app.person('ana')
      const circle = yield* createCircle(ana, 'Clouds')
      const uri = yield* app.uriOf(ana, circle)
      const threads = `${circle}/threads`

      // The thread and its opening post are one commit. Storing the post fails.
      yield* sql`CREATE TABLE broken (id INTEGER)`
      yield* sql`INSERT INTO broken VALUES (1)`
      yield* sql`CREATE TRIGGER break_posts BEFORE INSERT ON record
        WHEN NEW.collection = 'garden.msg.post' AND EXISTS (SELECT 1 FROM broken)
        BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`
      yield* printedBy(
        Effect.gen(function* () {
          yield* app.request(ana, 'POST', threads, {
            title: 'Cumulus',
            text: 'Like cotton',
            circle: uri,
          })
          // The write only waits a few seconds for the index.
          yield* Effect.promise(() =>
            vi.waitFor(() => assert.include(printedSoFar(), 'disk trouble'), { timeout: 15_000 }),
          )
          assert.include(printedSoFar(), `Could not read the repo of ${ana.did}`)
          const without = yield* app.request(ana, 'GET', threads)
          assert.notInclude(without.body, 'Like cotton')
          yield* sql`DELETE FROM broken`
        }),
      )
      const healed = yield* app.eventually(ana, threads, ({ body }) => body.includes('Like cotton'))
      assert.include(healed.body, 'Cumulus')
    }),
  )

  it.effect('a deactivated account disappears, comes back, and holds nobody else up', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const [bela, cleo] = yield* Effect.all([app.person('bela'), app.person('cleo')], {
        concurrency: 2,
      })
      yield* createCircle(bela, 'Knots')
      const setActive = (method: 'activateAccount' | 'deactivateAccount') =>
        Effect.promise(() =>
          bela.client.agent.fetchHandler(`/xrpc/com.atproto.server.${method}`, {
            method: 'POST',
            ...(method === 'deactivateAccount' && {
              headers: { 'content-type': 'application/json' },
              body: '{}',
            }),
          }),
        )
      // The first two events describe a state that's over when they are read.
      yield* setActive('deactivateAccount')
      yield* setActive('activateAccount')
      yield* setActive('deactivateAccount')
      yield* createCircle(cleo, 'Bells')
      const without = yield* app.eventually(cleo, '/api/circles', ({ body }) =>
        body.includes('Bells'),
      )
      assert.notInclude(without.body, 'Knots')
      yield* setActive('activateAccount')
      yield* app.eventually(cleo, '/api/circles', ({ body }) => body.includes('Knots'))
    }),
  )
})
