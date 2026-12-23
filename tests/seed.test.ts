import { assert, layer } from '@effect/vitest'
import { Effect } from 'effect'
import { seed } from '../local/seed/seed.ts'
import { circles, people } from '../local/seed/world.ts'
import { LocalNetwork } from '../local/LocalNetwork.ts'
import { publicUrl, TestApp } from './support/TestApp.ts'

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('seed', (it) => {
  it.effect('fills the network once, and running it again changes nothing', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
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
      const { key } = yield* app.findCircle(rngesus, 'Back Room')
      const members = `/api/circles/rngesus.test/${key}/members`
      yield* app.request(rngesus, 'DELETE', `${members}/jonas.test`)
      yield* app.request(rngesus, 'POST', `/api/circles/rngesus.test/${key}/threads`, {
        title: 'Mine',
        text: 'Written by hand',
      })
      const changed = yield* app.request(rngesus, 'GET', feed)
      const changedMembers = yield* app.request(rngesus, 'GET', members)
      yield* seed({ pdsUrl, publicUrl })
      yield* Effect.sleep('500 millis')
      assert.strictEqual((yield* app.request(rngesus, 'GET', feed)).body, changed.body)
      const after = yield* app.request(rngesus, 'GET', members)
      assert.strictEqual(after.body, changedMembers.body)
      assert.notInclude(after.body, 'jonas')
      assert.include(changed.body, 'Mine')
      assert.isAtLeast(people.length, 7)
    }),
  )
})
