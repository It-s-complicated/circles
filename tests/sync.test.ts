import { assert, layer } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { SqlClient } from 'effect/sql'
import { TestApp } from './support/TestApp.ts'

const Ref = Schema.fromJsonString(Schema.Struct({ owner: Schema.String, key: Schema.String }))

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('public sync', (it) => {
  it.effect('a record that could not be indexed comes back', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const sql = yield* SqlClient.SqlClient
      const ana = yield* app.person('ana')
      const created = yield* app.request(ana, 'POST', '/api/circles', {
        name: 'Clouds',
        description: '',
        isPrivate: false,
      })
      const { key, owner } = yield* Schema.decodeEffect(Ref)(created.body)
      const threads = `/api/circles/${owner}/${key}/threads`

      // The thread and its opening post are one commit. Storing the post fails.
      yield* sql`CREATE TABLE broken (id INTEGER)`
      yield* sql`INSERT INTO broken VALUES (1)`
      yield* sql`CREATE TRIGGER break_posts BEFORE INSERT ON record
        WHEN NEW.collection = 'garden.msg.post' AND EXISTS (SELECT 1 FROM broken)
        BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`
      yield* app.request(ana, 'POST', threads, { title: 'Cumulus', text: 'Like cotton' })
      const without = yield* app.request(ana, 'GET', threads)
      assert.notInclude(without.body, 'Like cotton')

      yield* sql`DELETE FROM broken`
      const healed = yield* app.eventually(ana, threads, ({ body }) => body.includes('Like cotton'))
      assert.include(healed.body, 'Cumulus')
    }),
  )
})
