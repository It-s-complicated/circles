import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'

import { circlesElsewhere, devPassword } from '../packages/network/src/world.ts'
import { decode, eventually, keyOf, places, scoresIn, startApps } from './support.mjs'

// Zoe and Ines live on a second PDS. In both apps they should be people like
// everyone else.

const WEATHER = 'Windowsill Weather'
const TENT = 'The Borrowed Tent'
const LONG_WAY = 'The Long Way Round'
const seeded = (name) => circlesElsewhere.find((circle) => circle.name === name)

// What the apps say when they can't reach the second PDS.
const UNLISTED =
  /Could not list the repos of http:\/\/localhost:3352: (HttpClientError TransportError|TimeoutError)/
const UNANSWERED = {
  effect: /A repo in a private circle could not be pulled: TimeoutError/,
  solid: /Records in a private circle could not be fetched: .*TimeoutError/,
}

let apps
let isSecondOff = false
/** The lines about the second PDS while it was off, which aren't printed. */
const complaints = []
function isExpected(line) {
  if (!isSecondOff) return false
  if (![UNLISTED, ...Object.values(UNANSWERED)].some((expected) => expected.test(line)))
    return false
  complaints.push(line)
  return true
}

before(async () => {
  apps = await startApps(5, { secondPdsPort: 3352, isExpected })
})
after(() => apps?.stop())

/** Turns the second PDS off until `work` is done. */
async function whileSecondIsOff(work) {
  complaints.length = 0
  isSecondOff = true
  try {
    await apps.network.second.stop()
    try {
      await work()
    } finally {
      await apps.network.second.start()
    }
  } finally {
    isSecondOff = false
  }
}

/** Where a circle is, and its URI, as someone finds it on the list. */
async function find({ effect }, name) {
  const { body } = await effect.api('/circles')
  const circle = body.find((one) => one.name === name)
  assert.ok(circle, `${name} is not on the list`)
  return { ...places(circle), uri: (await effect.api(places(circle).effect)).body.uri }
}

/** Both apps have to show everything that the seed wrote in a circle, with the same scores. */
async function compareCircle({ effect, solid }, at, name) {
  const { threads } = (await effect.api(`${at.effect}/threads`)).body
  assert.deepEqual(
    threads.map(({ title }) => title).toSorted(),
    seeded(name)
      .threads.map(({ title }) => title)
      .toSorted(),
  )
  const scores = Object.fromEntries(threads.map(({ rkey, score }) => [rkey, score]))
  assert.deepEqual(scoresIn((await solid.page(at.solid)).html), scores)
  for (const { author, rkey } of threads) {
    const { comments } = (await effect.api(`${at.effect}/threads/${author.name}/${rkey}`)).body
    const { html } = await solid.page(`${at.solid}/t/${author.name}/${rkey}`)
    for (const comment of comments) {
      assert.ok(decode(html).includes(comment.text), comment.text)
      assert.ok(html.includes(`@${comment.author.name}`), comment.author.name)
    }
    assert.deepEqual(
      scoresIn(html),
      Object.fromEntries(comments.map(({ uri, score }) => [keyOf(uri), score])),
    )
  }
}

/** Starts a thread in both apps, and waits until each shows both. */
async function writeInBoth(writer, reader, at, title) {
  const thread = { title: `${title}, in Effect`, text: 'Hello from here.', circle: at.uri }
  const { status } = await writer.effect.api(`${at.effect}/threads`, 'POST', thread)
  assert.equal(status, 200)
  await writer.solid.submit(`${at.solid}/new`, 'submitThread', {
    title: `${title}, in Solid`,
    text: 'Hello from there.',
  })
  await eventually(async () => {
    const pages = [
      await reader.solid.page(at.solid),
      await reader.effect.page(`/c${at.effect.slice(8)}`),
    ]
    for (const { html } of pages) {
      for (const app of ['Effect', 'Solid']) assert.ok(decode(html).includes(`${title}, in ${app}`))
    }
  })
}

test('a public circle from the second PDS is there for everyone', async () => {
  for (const name of [undefined, 'rngesus', 'ines']) {
    const someone = await apps.browser(name)
    await compareCircle(someone, await find(someone, WEATHER), WEATHER)
  }
})

test('two subscriptions from the same account on another PDS count as one follower', async () => {
  const milo = await apps.browser('milo')
  const at = await find(milo, WEATHER)
  const { pdsUrl } = apps.network
  const { accessJwt, did } = await call(pdsUrl, 'server.createSession', {
    body: { identifier: 'milo.test', password: devPassword },
  })
  const collection = 'garden.msg.subscription'
  const value = { $type: collection, group: at.uri, createdAt: new Date().toISOString() }
  const follow = { $type: 'com.atproto.repo.applyWrites#create', collection, value }
  const { results } = await call(pdsUrl, 'repo.applyWrites', {
    token: accessJwt,
    body: { repo: did, writes: [follow, follow] },
  })
  assert.notEqual(results[0].uri, results[1].uri)

  const followers = seeded(WEATHER).followers.length + 2 // The owner and Milo also follow.
  await eventually(async () => {
    const { body } = await milo.effect.api(at.effect)
    assert.equal(body.followers, followers)
    assert.equal(body.isFollowing, true)
    const { html } = await milo.solid.page(at.solid)
    assert.ok(html.includes(`${followers} followers`))
    assert.ok(html.includes('Unfollow'))
  })
})

test('people from the second PDS sign in there', async () => {
  const visitor = await apps.browser()
  for (const origin of Object.values(visitor.origins)) {
    const response = await fetch(`${origin}/oauth/sign-in`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'sec-fetch-site': 'same-origin' },
      body: new URLSearchParams({ handle: 'zoe.elsewhere', returnTo: '/' }),
    })
    const location = new URL(response.headers.get('location'), origin)
    assert.equal(location.origin, apps.network.second.pdsUrl)
    assert.equal(location.pathname, '/oauth/authorize')
  }
})

test('people from both PDSes write in the same public circles', async () => {
  const [zoe, milo, visitor] = await Promise.all(['zoe', 'milo', undefined].map(apps.browser))
  await writeInBoth(zoe, visitor, await find(zoe, 'Slow Trains'), 'Zoe on the first PDS')
  await writeInBoth(milo, visitor, await find(milo, WEATHER), 'Milo on the second PDS')
})

const statuses = async ({ effect, solid }, at) => [
  (await effect.api(at.effect)).status,
  (await solid.page(at.solid)).status,
]

test('private circles reach across both PDSes, for members only', async () => {
  const [rngesus, zoe, milo, ines, petra] = await Promise.all(
    ['rngesus', 'zoe', 'milo', 'ines', 'petra'].map(apps.browser),
  )
  const tent = await find(rngesus, TENT)
  const longWay = await find(zoe, LONG_WAY)
  for (const [someone, at, name] of [
    [rngesus, tent, TENT],
    [zoe, tent, TENT],
    [zoe, longWay, LONG_WAY],
    [milo, longWay, LONG_WAY],
  ]) {
    await compareCircle(someone, at, name)
  }
  for (const outsider of [ines, petra]) {
    for (const at of [tent, longWay]) assert.deepEqual(await statuses(outsider, at), [404, 404])
  }

  // Lets Ines in by name, once in each app, and removes her in the other.
  await rngesus.solid.submit(`${tent.solid}/members`, 'submitMember', { handle: 'ines.elsewhere' })
  assert.deepEqual(await statuses(ines, tent), [200, 200])
  const member = `${tent.effect}/members/ines.elsewhere`
  assert.equal((await rngesus.effect.api(member, 'DELETE')).status, 204)
  await eventually(async () => assert.deepEqual(await statuses(ines, tent), [404, 404]), 2000)
  assert.equal((await rngesus.effect.api(member, 'PUT')).status, 204)
  assert.deepEqual(await statuses(ines, tent), [200, 200])
  const { did } = (await rngesus.effect.api(`${tent.effect}/members`)).body.find(
    ({ name }) => name === 'ines.elsewhere',
  )
  await rngesus.solid.submit(`${tent.solid}/members`, 'submitMemberRemoval', {}, { matching: did })
  await eventually(async () => assert.deepEqual(await statuses(ines, tent), [404, 404]), 2000)
})

test('while the second PDS is off the apps go on, and catch up afterwards', async () => {
  const [rngesus, milo, zoe] = await Promise.all(['rngesus', 'milo', 'zoe'].map(apps.browser))
  const at = await find(milo, WEATHER)
  const [{ title }] = seeded(WEATHER).threads
  await whileSecondIsOff(async () => {
    for (const app of [rngesus.solid, rngesus.effect]) {
      assert.equal((await app.page('/')).status, 200)
    }
    await writeInBoth(milo, rngesus, at, 'While Ines was away')
    assert.ok(decode((await rngesus.solid.page(at.solid)).html).includes(title))
  })
  await writeInBoth(zoe, rngesus, at, 'Back again')
})

test('a PDS that never answers does not take a circle down for the others', async () => {
  const [rngesus, zoe] = await Promise.all(['rngesus', 'zoe'].map(apps.browser))
  const tent = await find(rngesus, TENT)
  const [{ title }] = seeded(TENT).threads
  const see = () =>
    Promise.all([rngesus.solid.page(tent.solid), rngesus.effect.page(`/c${tent.effect.slice(8)}`)])
  await see()
  // Each app knows what was written in it, but not yet what was written in the other.
  await zoe.effect.api(`${tent.effect}/threads`, 'POST', {
    title: 'Peg twelve',
    text: 'Under the bath.',
    circle: tent.uri,
  })
  await zoe.solid.submit(`${tent.solid}/new`, 'submitThread', {
    title: 'Peg thirteen',
    text: 'Ha.',
  })
  await whileSecondIsOff(async () => {
    const connections = new Set()
    const silence = createServer((socket) => connections.add(socket.on('error', () => {})))
    silence.listen(3352, '127.0.0.1')
    await once(silence, 'listening')
    try {
      for (const { html, status } of await see()) {
        assert.equal(status, 200)
        assert.ok(decode(html).includes(title))
      }
      await eventually(() => {
        for (const unanswered of Object.values(UNANSWERED)) {
          assert.ok(
            complaints.some((line) => unanswered.test(line)),
            `Nobody said: ${unanswered}`,
          )
        }
      })
    } finally {
      for (const socket of connections) socket.destroy()
      silence.close()
      await once(silence, 'close')
    }
  })
  await eventually(async () => {
    for (const { html } of await see()) {
      for (const peg of ['Peg twelve', 'Peg thirteen']) assert.ok(html.includes(peg))
    }
  })
})

/** Calls a PDS with the password's token, for what no app does. */
async function call(service, method, { body, params = {}, token, type = 'application/json' } = {}) {
  const response = await fetch(
    `${service}/xrpc/com.atproto.${method}?${new URLSearchParams(params)}`,
    {
      ...(body !== undefined && {
        method: 'POST',
        body: type.endsWith('json') ? JSON.stringify(body) : body,
      }),
      headers: {
        ...(body !== undefined && { 'content-type': type }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
    },
  )
  assert.ok(response.ok, `${method} answered ${response.status}: ${await response.clone().text()}`)
  return response.headers.get('content-type')?.includes('json')
    ? response.json()
    : Buffer.from(await response.arrayBuffer())
}

/** Moves an account to the second PDS, as atproto describes it. Returns how to write there. */
async function move(name) {
  const { pdsUrl, second } = apps.network
  const login = { identifier: `${name}.test`, password: devPassword }
  const { accessJwt: old, did } = await call(pdsUrl, 'server.createSession', { body: login })
  const { did: aud } = await call(second.pdsUrl, 'server.describeServer')
  const params = { aud, lxm: 'com.atproto.server.createAccount' }
  const { token } = await call(pdsUrl, 'server.getServiceAuth', { token: old, params })
  const account = {
    did,
    handle: `${name}.elsewhere`,
    email: `${name}@example.test`,
    password: devPassword,
  }
  const { accessJwt } = await call(second.pdsUrl, 'server.createAccount', { token, body: account })
  const repo = await call(pdsUrl, 'sync.getRepo', { params: { did } })
  const type = 'application/vnd.ipld.car'
  await call(second.pdsUrl, 'repo.importRepo', { token: accessJwt, body: repo, type })

  // The old PDS signs the new address, with a code that it would send by mail.
  await fetch(`${pdsUrl}/xrpc/com.atproto.identity.requestPlcOperationSignature`, {
    method: 'POST',
    headers: { authorization: `Bearer ${old}` },
  })
  const accounts = new DatabaseSync(join(apps.directory, 'pds/account.sqlite'), { readOnly: true })
  const code = accounts.prepare('SELECT token FROM email_token WHERE did = ?').get(did)
  accounts.close()
  const wanted = await call(second.pdsUrl, 'identity.getRecommendedDidCredentials', {
    token: accessJwt,
  })
  const signed = await call(pdsUrl, 'identity.signPlcOperation', {
    token: old,
    body: { token: code.token, ...wanted },
  })
  await call(second.pdsUrl, 'identity.submitPlcOperation', { token: accessJwt, body: signed })
  await fetch(`${second.pdsUrl}/xrpc/com.atproto.server.activateAccount`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessJwt}` },
  })
  await call(pdsUrl, 'server.deactivateAccount', { token: old, body: {} })
  return (method, body) =>
    call(second.pdsUrl, method, { token: accessJwt, body: { repo: did, ...body } })
}

test('someone who moves to the second PDS keeps what they wrote', async () => {
  const visitor = await apps.browser()
  const at = await find(visitor, WEATHER)
  const title = 'Four kinds of rain between two bus stops'
  /** Who wrote it, as each app shows it. */
  const writers = async () => {
    const { threads } = (await visitor.effect.api(`${at.effect}/threads`)).body
    const { html } = await visitor.solid.page(at.solid)
    const article = html
      .split('<article')
      .slice(1)
      .find((one) => decode(one).includes(title))
    return [
      threads.find((thread) => thread.title === title)?.author.name,
      /title="did:[^"]+">@([^<]+)/.exec(article ?? '')?.[1],
    ]
  }
  assert.deepEqual(await writers(), ['petra.test', 'petra.test'])
  const petra = await move('petra')
  const moved = ['petra.elsewhere', 'petra.elsewhere']
  await eventually(async () => assert.deepEqual(await writers(), moved))
  const post = { $type: 'garden.msg.thread', group: at.uri, title: 'New window, same rain' }
  const record = { ...post, publishedAt: new Date().toISOString() }
  await petra('repo.createRecord', { collection: post.$type, record })
  await eventually(async () => {
    for (const html of [
      (await visitor.solid.page(at.solid)).html,
      (await visitor.effect.page(`/c${at.effect.slice(8)}`)).html,
    ]) {
      assert.ok(decode(html).includes(title))
      assert.ok(decode(html).includes(post.title))
    }
  })
})
