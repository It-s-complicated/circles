import { assert, describe, it, layer } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { atMost } from '#components/fields'
import { charactersLeft, limits } from '#domain/limits'
import { TestApp } from './support/TestApp.ts'

/** One character to a reader, eight units to JavaScript and 18 bytes. */
const family = '👩‍👩‍👧'

describe('characters left', () => {
  it('are only mentioned once there are few', () => {
    assert.isNull(charactersLeft('', limits.name))
    assert.isNull(charactersLeft('a'.repeat(59), limits.name))
    assert.strictEqual(charactersLeft('a'.repeat(60), limits.name), 20)
    assert.strictEqual(charactersLeft('a'.repeat(83), limits.name), -3)
    assert.isNull(charactersLeft('a'.repeat(35_999), limits.post))
    assert.strictEqual(charactersLeft('a'.repeat(36_000), limits.post), 4_000)
  })

  it('count what a reader counts, and no space around it', () => {
    assert.isNull(charactersLeft(family.repeat(59), limits.name))
    assert.strictEqual(charactersLeft(`  ${family.repeat(79)}  `, limits.name), 1)
  })
})

describe('a rule', () => {
  it('says whether there are too many characters or too many bytes', () => {
    const complaints = (text: string) =>
      atMost(limits.name).flatMap(([accepts, message]) => (accepts(text) ? [] : [message]))
    assert.deepStrictEqual(complaints(family.repeat(80)), [])
    assert.deepStrictEqual(complaints('a'.repeat(81)), ['Use at most 80 characters'])
    assert.deepStrictEqual(complaints(`a${'\u0301'.repeat(2_500)}`), [
      'This takes up too much space. Use fewer combined accents or emoji',
    ])
  })
})

layer(TestApp.layer, { excludeTestServices: true, timeout: '60 seconds' })('limits', (it) => {
  it.effect('people can write that much, and not one character more', () =>
    Effect.gen(function* () {
      const app = yield* TestApp
      const owner = yield* app.person('limits-owner')
      const post = (path: string, body: unknown) => app.request(owner, 'POST', path, body)

      const circle = { name: family.repeat(80), description: family.repeat(500), isPrivate: true }
      for (const wrong of [
        { ...circle, name: `${circle.name}!` },
        { ...circle, description: `${circle.description}!` },
        // Few characters, but more bytes than a record may have.
        { ...circle, name: `a${'\u0301'.repeat(2_500)}` },
      ]) {
        assert.strictEqual((yield* post('/api/circles', wrong)).status, 400)
      }
      const made = yield* post('/api/circles', circle)
      assert.strictEqual(made.status, 200, made.body)
      const { key } = yield* Schema.decodeEffect(
        Schema.fromJsonString(Schema.Struct({ key: Schema.String })),
      )(made.body)
      const path = `/api/circles/${owner.name}/${key}`
      const uri = yield* app.uriOf(owner, path)

      const thread = { title: family.repeat(200), text: family.repeat(40_000), circle: uri }
      for (const wrong of [
        { ...thread, title: `${thread.title}!` },
        { ...thread, text: `${thread.text}!` },
      ]) {
        assert.strictEqual((yield* post(`${path}/threads`, wrong)).status, 400)
      }
      const posted = yield* post(`${path}/threads`, thread)
      assert.strictEqual(posted.status, 200, posted.body.slice(0, 200))
      const { rkey } = yield* Schema.decodeEffect(
        Schema.fromJsonString(Schema.Struct({ rkey: Schema.String })),
      )(posted.body)
      const at = `${path}/threads/${owner.name}/${rkey}`

      const answer = {
        text: family.repeat(10_000),
        replyTo: null,
        thread: yield* app.uriOf(owner, at),
      }
      const tooLong = yield* post(`${at}/comments`, { ...answer, text: `${answer.text}!` })
      assert.strictEqual(tooLong.status, 400)
      assert.strictEqual((yield* post(`${at}/comments`, answer)).status, 200)

      const { body } = yield* app.request(owner, 'GET', at)
      assert.include(body, `"text":"${thread.text}"`)
      assert.include(body, `"text":"${answer.text}"`)
    }),
  )
})
