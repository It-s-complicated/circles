import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

import { eventually, keyOf, places, scoresIn, startApps } from './support.mjs'

// One circle, used through both apps. Each has its own index, so what one
// writes only reaches the other through the PDS.

let apps
before(async () => {
  apps = await startApps(1)
})
after(() => apps?.stop())

/** Follows Solid's redirect to a new circle, and says where it is in both apps. */
function placeOf(path) {
  const [, owner, mark, key] = /^\/c\/([^/]+)\/(!?)([^/]+)$/.exec(
    new URL(path, 'http://app').pathname,
  )
  return places({ owner, key, isPrivate: mark === '!' })
}

test('a private circle works across both apps, and closes in both at once', async () => {
  const [tobias, hal, petra, visitor] = await Promise.all(
    ['tobias', 'hal', 'petra', undefined].map(apps.browser),
  )

  // Tobias makes it and lets Hal in, both in Solid.
  const name = 'Cable Inventory'
  const at = placeOf(
    await tobias.solid.submit('/circles/new', 'submitCircle', {
      name,
      description: 'Whose is the red one?',
      visibility: 'private',
    }),
  )
  await tobias.solid.submit(`${at.solid}/members`, 'submitMember', { handle: 'hal.test' })

  // Hal opens it in Effect, which has never heard of it, and starts a thread.
  const found = await hal.effect.api(at.effect)
  assert.equal(found.body.name, name)
  const title = 'I have found three red ones'
  const thread = await hal.effect.api(`${at.effect}/threads`, 'POST', {
    title,
    text: 'None of them are mine.',
    circle: found.body.uri,
  })
  assert.equal(thread.status, 200)
  const { rkey } = thread.body
  const inSolid = `${at.solid}/t/hal.test/${rkey}`
  const inEffect = `${at.effect}/threads/hal.test/${rkey}`

  // Tobias answers the thread in Solid, and Hal answers the answer in Effect.
  await tobias.solid.submit(inSolid, 'submitComment', { text: 'They are labelled.' })
  const seen = await eventually(async () => {
    const { body } = await hal.effect.api(inEffect)
    assert.equal(body.comments.length, 1)
    return body
  })
  const [answer] = seen.comments
  assert.equal(seen.thread.text, 'None of them are mine.')
  assert.equal(answer.text, 'They are labelled.')
  assert.equal(answer.parent, null, 'An answer to the thread is a top-level comment')
  const reply = { text: 'In Klingon.', replyTo: answer.uri, thread: seen.thread.uri }
  assert.equal((await hal.effect.api(`${inEffect}/comments`, 'POST', reply)).status, 200)
  const vote = { subject: seen.thread.uri, direction: 'up' }
  assert.equal((await tobias.effect.api(`${at.effect}/vote`, 'PUT', vote)).status, 204)
  await eventually(async () => {
    const { html } = await tobias.solid.page(inSolid)
    assert.ok(html.includes('In Klingon.'))
    assert.equal(Object.keys(scoresIn(html)).length, 2)
    assert.match(html, /<output[^>]*>1</)
  })

  // Nobody else can tell that it exists.
  for (const outsider of [petra, visitor]) {
    assert.equal((await outsider.solid.page(at.solid)).status, 404)
    assert.equal((await outsider.solid.page(inSolid)).status, 404)
    assert.equal((await outsider.effect.api(at.effect)).status, 404)
    assert.equal((await outsider.effect.api(inEffect)).status, 404)
    for (const app of [outsider.solid, outsider.effect]) {
      assert.ok(!(await app.page('/circles')).html.includes(name))
    }
  }

  // Tobias removes Hal in Effect. Solid, which let Hal in, notices as well.
  assert.equal((await tobias.effect.api(`${at.effect}/members/hal.test`, 'DELETE')).status, 204)
  assert.equal((await hal.effect.api(at.effect)).status, 404)
  await eventually(async () => assert.equal((await hal.solid.page(at.solid)).status, 404), 2000)
  const left = await tobias.solid.page(at.solid)
  assert.equal(left.status, 200)
  assert.ok(!left.html.includes(title), 'What Hal wrote left with him')
  assert.deepEqual((await tobias.effect.api(`${at.effect}/threads`)).body.threads, [])
})

test('a public conversation continues across both apps', async () => {
  const [wren, priya] = await Promise.all(['wren', 'priya'].map(apps.browser))
  const created = await priya.effect.api('/circles', 'POST', {
    name: 'Fog Reports',
    description: 'How much of it there was.',
    isPrivate: false,
  })
  assert.equal(created.status, 200)
  const at = places({ ...created.body, isPrivate: false })
  await eventually(async () => assert.equal((await wren.solid.page(at.solid)).status, 200))

  const location = await wren.solid.submit(`${at.solid}/new`, 'submitThread', {
    title: 'Quite a lot of it',
    text: 'I could not see the fog for the fog.',
  })
  const rkey = keyOf(new URL(location, 'http://app').pathname)
  const inEffect = `${at.effect}/threads/wren.test/${rkey}`
  const inSolid = `${at.solid}/t/wren.test/${rkey}`
  const { thread } = await eventually(async () => {
    const { body, status } = await priya.effect.api(inEffect)
    assert.equal(status, 200)
    return body
  })
  assert.equal(thread.text, 'I could not see the fog for the fog.')

  const comment = { text: 'Same here.', replyTo: null, thread: thread.uri }
  const { body } = await priya.effect.api(`${inEffect}/comments`, 'POST', comment)
  await eventually(async () => {
    const { html } = await wren.solid.page(inSolid)
    assert.ok(html.includes(`id="${keyOf(body.uri)}"`))
  })

  // Changing a vote in the other app replaces it instead of adding one.
  const vote = (direction) =>
    wren.effect.api(`${at.effect}/vote`, 'PUT', { subject: body.uri, direction })
  for (const [direction, score] of [
    ['up', 1],
    ['down', -1],
    [null, 0],
  ]) {
    await vote(direction)
    await eventually(async () => {
      const { html } = await priya.solid.page(inSolid)
      assert.equal(scoresIn(html)[keyOf(body.uri)], score)
    })
  }
})

test('what an owner hides in one app is hidden in the other', async () => {
  const [priya, wren] = await Promise.all(['priya', 'wren'].map(apps.browser))
  const created = await priya.effect.api('/circles', 'POST', {
    name: 'Lost Umbrellas',
    description: '',
    isPrivate: true,
  })
  const at = places({ ...created.body, isPrivate: true })
  const { uri: circle } = (await priya.effect.api(at.effect)).body
  assert.equal((await priya.effect.api(`${at.effect}/members/wren.test`, 'PUT')).status, 204)
  const title = 'Not mine, I was only looking'
  const thread = { title, text: 'It was already open.', circle }
  const { rkey } = (await wren.effect.api(`${at.effect}/threads`, 'POST', thread)).body
  const inEffect = `${at.effect}/threads/wren.test/${rkey}`
  const inSolid = `${at.solid}/t/wren.test/${rkey}`
  const moderate = (action) =>
    priya.solid.submit(inSolid, 'submitModeration', {}, { matching: `"${action}"` })
  const forWren = async () => {
    const { body } = await wren.effect.api(inEffect)
    const { html } = await wren.solid.page(inSolid)
    return [body.thread.title === title, html.includes(title)]
  }

  await moderate('hide')
  await eventually(async () => assert.deepEqual(await forWren(), [false, false]))
  assert.ok((await priya.solid.page(at.solid)).html.includes(title))
  const { uri: subject } = (await priya.effect.api(inEffect)).body.thread
  const restored = { subject, action: 'unhide' }
  assert.equal((await priya.effect.api(`${inEffect}/moderation`, 'PUT', restored)).status, 204)
  await eventually(async () => assert.deepEqual(await forWren(), [true, true]))

  await moderate('lock')
  const comment = { text: 'It is raining.', replyTo: null, thread: subject }
  await eventually(async () => {
    const { body } = await wren.effect.api(inEffect)
    assert.equal(body.thread.isLocked, true)
  })
  assert.equal((await wren.effect.api(`${inEffect}/comments`, 'POST', comment)).status, 403)
  assert.equal((await priya.effect.api(`${inEffect}/comments`, 'POST', comment)).status, 200)
})
