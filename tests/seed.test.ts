import { assert, layer } from '@effect/vitest'
import { Effect } from 'effect'
import { Atproto, spaceUri } from '#server/Atproto'
import { seed } from '../local/seed/seed.ts'
import { circles } from '../local/seed/world.ts'
import { LocalNetwork } from '../local/LocalNetwork.ts'
import { publicUrl, TestApp } from './support/TestApp.ts'

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('seed', (it) => {
  it.effect('fills the network once, and running it again changes nothing', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const atproto = yield* Atproto
      const { pdsUrl } = yield* LocalNetwork
      yield* seed({ pdsUrl, publicUrl })
      const [rngesus, imke] = yield* Effect.all([app.signIn('rngesus'), app.signIn('imke')], {
        concurrency: 2,
      })

      const publicCircles = circles.filter(({ members }) => members === undefined)
      const feed = '/api/feed?scope=all&sort=top'
      const [before, theirs] = yield* Effect.all(
        [
          app.eventually(rngesus, '/api/circles', ({ body }) =>
            publicCircles.every(({ name }) => body.includes(`"${name}"`)),
          ),
          app.request(imke, 'GET', '/api/circles'),
        ],
        { concurrency: 1 },
      )
      for (const name of ['Tiny Tools', 'Back Room', 'Allotment 14']) {
        assert.include(before.body, name)
      }
      assert.notInclude(before.body, 'Surprise')
      assert.notInclude(theirs.body, 'Surprise')

      // Someone undoes part of the seed and adds something. Both have to last.
      const { key, uri } = yield* app.findCircle(rngesus, 'Back Room')
      const members = `/api/circles/rngesus.test/${key}/members`
      yield* app.request(rngesus, 'DELETE', `${members}/jonas.test`)
      yield* app.request(rngesus, 'POST', `/api/circles/rngesus.test/${key}/threads`, {
        title: 'Mine',
        text: 'Written by hand',
        circle: uri,
      })
      const jonas = yield* app.signIn('jonas')
      const tools = yield* app.findCircle(jonas, 'Tiny Tools')
      yield* app.request(
        jonas,
        'DELETE',
        `/api/circles/rngesus.test/${tools.key}/subscription?circle=${encodeURIComponent(tools.uri)}`,
      )
      const mine = yield* app.request(jonas, 'GET', '/api/circles')
      const changed = yield* app.request(rngesus, 'GET', feed)
      const changedMembers = yield* app.request(rngesus, 'GET', members)
      yield* seed({ pdsUrl, publicUrl })
      yield* Effect.sleep('500 millis')
      assert.strictEqual((yield* app.request(rngesus, 'GET', feed)).body, changed.body)
      assert.strictEqual((yield* app.request(jonas, 'GET', '/api/circles')).body, mine.body)
      const after = yield* app.request(rngesus, 'GET', members)
      assert.strictEqual(after.body, changedMembers.body)
      assert.notInclude(after.body, 'jonas')
      assert.include(changed.body, 'Mine')

      // A first run that stopped halfway left a space without its group, and
      // without some of the records. The next run completes it.
      const { key: plot } = yield* app.findCircle(rngesus, 'Allotment 14')
      const threads = `/api/circles/mara.test/${plot}/threads?sort=top`
      const mara = yield* app.signIn('mara')
      const plotMembers = `/api/circles/mara.test/${plot}/members`
      yield* app.request(mara, 'DELETE', `${plotMembers}/priya.test`)
      const whole = yield* app.request(rngesus, 'GET', threads)
      yield* Effect.promise(() =>
        atproto.openSpace(mara.client, spaceUri(mara.did, plot)).clearRecords(),
      )
      assert.strictEqual((yield* app.request(rngesus, 'GET', threads)).status, 404)
      yield* seed({ pdsUrl, publicUrl })
      const restored = yield* app.eventually(rngesus, threads, ({ status }) => status === 200)
      assert.strictEqual(restored.body, whole.body)
      // Completing it doesn't let anyone back in.
      const { body: plotters } = yield* app.request(mara, 'GET', plotMembers)
      assert.include(plotters, 'theo.test')
      assert.notInclude(plotters, 'priya.test')
    }),
  )
})
