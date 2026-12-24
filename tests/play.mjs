import assert from 'node:assert/strict'

import { looksAfter } from './rules.ts'
import { decode, eventually, keyOf, places, scoresIn } from './support.mjs'

/** @import { Action, App, Plan, Seen, SeenByAll, Who } from './rules.ts' */

const names = { owner: 'tobias', first: 'hal', second: 'wren', outsider: 'petra' }

/** Signs in everyone who takes part, and makes a public circle to wait with. */
export async function openTable(apps) {
  const [owner, first, second, outsider, visitor] = await Promise.all(
    [...Object.values(names), undefined].map(apps.browser),
  )
  const browsers = { owner, first, second, outsider, visitor }
  const bell = await open(owner, false, 'Bell')
  await eventually(async () => assert.equal((await owner.solid.page(bell.solid)).status, 200))
  return { browsers, bell }
}

async function open({ effect }, isPrivate, name) {
  const { body, status } = await effect.api('/circles', 'POST', {
    name,
    description: '',
    isPrivate,
  })
  assert.equal(status, 200)
  const at = places({ ...body, isPrivate })
  return { ...at, uri: (await effect.api(at.effect)).body.uri }
}

/**
 * Plays a plan through both apps in a circle of its own, and passes on what
 * everyone sees in each app.
 *
 * @param {Awaited<ReturnType<typeof openTable>>} table
 * @param {Plan} plan
 * @param {(index: number, app: App, seen: SeenByAll) => void} observe
 */
export async function play({ bell, browsers }, plan, observe) {
  const { actions, isPrivate } = plan
  const looks = looksAfter(plan)
  const { owner } = browsers
  const circle = await open(owner, isPrivate, 'Table')
  /** Where things are, by name. */
  const things = new Map()
  const nameOf = (key) => [...things].find(([, { uri }]) => keyOf(uri) === key)?.[0] ?? key

  // Both apps follow one firehose in order. Once something later has arrived
  // from the other app, so has everything before it.
  const catchUp = async () => {
    if (isPrivate) return
    const title = `Ring ${crypto.randomUUID()}`
    const { body } = await owner.effect.api(`${bell.effect}/threads`, 'POST', {
      title,
      text: 'From Effect.',
      circle: bell.uri,
    })
    const [, solidKey] = await Promise.all([
      eventually(async () => {
        const { status } = await owner.solid.page(`${bell.solid}/t/${body.author}/${body.rkey}`)
        assert.equal(status, 200)
      }),
      owner.solid
        .submit(`${bell.solid}/new`, 'submitThread', { title, text: 'From Solid.' })
        .then((path) => keyOf(new URL(path, 'http://app').pathname)),
    ])
    await eventually(async () => {
      const { status } = await owner.effect.api(`${bell.effect}/threads/tobias.test/${solidKey}`)
      assert.equal(status, 200)
    })
  }

  // The circle was made in Effect, and Solid has to hear of it first.
  await catchUp()
  for (const [index, action] of actions.entries()) {
    await act(action)
    if (!looks.includes(index)) continue
    const [solid, effect] = await Promise.all([everyone(seeSolid), everyone(seeEffect)])
    observe(index, 'solid', solid)
    observe(index, 'effect', effect)
  }

  /** @param {Action} action */
  async function act(action) {
    const { by, does } = action
    const browser = browsers[by]
    // Forms come from the owner's page: someone who may not see one can still send it.
    const send = (path, form, fields, matching) =>
      browser.solid.submit(path, form, fields, { matching, from: owner.solid })
    const inSolid = action.in === 'solid'

    if (does === 'let in' || does === 'remove') {
      const handle = `${names[action.whom]}.test`
      if (!inSolid) {
        const method = does === 'remove' ? 'DELETE' : 'PUT'
        await browser.effect.api(`${circle.effect}/members/${handle}`, method)
      } else if (does === 'let in') {
        await send(`${circle.solid}/members`, 'submitMember', { handle })
      } else {
        const members = await owner.effect.api(`${circle.effect}/members`)
        const did = members.body.find(({ name }) => name === handle)?.did
        // There is no button to remove someone who isn't there.
        if (did) await send(`${circle.solid}/members`, 'submitMemberRemoval', {}, did)
      }
      return
    }

    if (does === 'thread') {
      const { name, text } = action
      if (inSolid) await send(`${circle.solid}/new`, 'submitThread', { title: name, text })
      else {
        const thread = { title: name, text, circle: circle.uri }
        await browser.effect.api(`${circle.effect}/threads`, 'POST', thread)
      }
      await catchUp()
      const made = (await threadsOf(owner)).find(({ title }) => title === name)
      if (made) things.set(name, { uri: made.uri, at: `${made.author.name}/${made.rkey}` })
      return
    }

    const thread = things.get(action.thread)
    const path = `${circle.effect}/threads/${thread.at}`
    if (does === 'vote') {
      // Solid votes with a script. The browser tests cover that.
      await browser.effect.api(`${circle.effect}/vote`, 'PUT', {
        subject: things.get(action.on).uri,
        direction: { 1: 'up', [-1]: 'down', 0: null }[action.value],
      })
      await catchUp()
      return
    }

    const { name, text, to } = action
    const replyTo = to && things.get(to).uri
    if (inSolid) {
      const change = replyTo && ((args) => [args[0], replyTo])
      const options = { from: owner.solid, change }
      await browser.solid.submit(
        `${circle.solid}/t/${thread.at}`,
        'submitComment',
        { text },
        options,
      )
    } else {
      const comment = { text, replyTo, thread: thread.uri }
      await browser.effect.api(`${path}/comments`, 'POST', comment)
    }
    await catchUp()
    const { comments } = (await owner.effect.api(path)).body
    // Not whatever is new: writing something also brings back what someone wrote before.
    const made = comments.find((comment) => comment.text === text)
    if (made) things.set(name, { uri: made.uri })
  }

  async function threadsOf({ effect }) {
    return (await effect.api(`${circle.effect}/threads`)).body.threads
  }

  /**
   * @param {(browser: any, threads: string[]) => Promise<Seen>} see
   * @returns {Promise<SeenByAll>}
   */
  async function everyone(see) {
    const threads = [...things].filter(([, { at }]) => at).map(([name]) => name)
    const seen = Object.entries(browsers).map(async ([who, browser]) => [
      who,
      await see(browser, threads),
    ])
    return Object.fromEntries(await Promise.all(seen))
  }

  /** The threads someone can open, and where the circle's list of them says something else. */
  function withList(listed, threads) {
    const inList = new Set(listed.map(nameOf))
    const odd = inList.symmetricDifference(new Set(threads.map(([name]) => name)))
    return {
      ...Object.fromEntries(threads),
      ...(odd.size > 0 && { 'listed or there, but not both': [...odd] }),
    }
  }

  async function seeSolid({ solid }, threads) {
    const page = await solid.page(circle.solid)
    const listed = Object.keys(scoresIn(page.html))
    const pages = await Promise.all(
      threads.map(async (name) => [
        name,
        await solid.page(`${circle.solid}/t/${things.get(name).at}`),
      ]),
    )
    const found = pages.filter(([, { status }]) => status === 200)
    if (page.status !== 200) {
      return found.length === 0
        ? null
        : { 'reachable without the circle': found.map(([name]) => name) }
    }
    return withList(
      listed,
      found.map(([name, { html }]) => {
        const [thread, ...comments] = readArticles(html)
        const seen = comments.map(({ id, parent, ...rest }) => [
          nameOf(id),
          { ...rest, parent: parent && nameOf(parent) },
        ])
        const { id: _id, parent: _parent, ...votes } = thread
        return [name, { ...votes, comments: Object.fromEntries(seen) }]
      }),
    )
  }

  async function seeEffect({ effect }, threads) {
    const page = await effect.api(circle.effect)
    const details = await Promise.all(
      threads.map(async (name) => {
        const detail = await effect.api(`${circle.effect}/threads/${things.get(name).at}`)
        return [name, detail]
      }),
    )
    const found = details.filter(([, { status }]) => status === 200)
    if (page.status !== 200) {
      return found.length === 0
        ? null
        : { 'reachable without the circle': found.map(([name]) => name) }
    }
    const listed = (await threadsOf({ effect })).map(({ uri }) => keyOf(uri))
    return withList(
      listed,
      found.map(([name, { body }]) => {
        const comments = body.comments.map((comment) => [
          nameOf(keyOf(comment.uri)),
          { ...shown(comment), parent: comment.parent && nameOf(keyOf(comment.parent)) },
        ])
        return [name, { ...shown(body.thread), comments: Object.fromEntries(comments) }]
      }),
    )
  }
}

/** What Effect's API says about a thread or comment, as the rules put it. */
const shown = ({ score, text, vote }) => ({ text, score, vote: { up: 1, down: -1 }[vote] ?? 0 })

/** The thread on a page of Solid's and then its comments, with who answers whom from how they are nested. */
function readArticles(html) {
  const articles = []
  const around = []
  for (const [tag] of html.matchAll(
    /<article[^>]*>|<\/article>|<output[^>]*>-?\d+|<p [^>]*whitespace-pre-line[^>]*>[^<]*|aria-label="Vote (?:up|down)" aria-pressed="true"/g,
  )) {
    const current = around.at(-1)
    if (tag.startsWith('<article')) {
      const article = {
        id: / id="([^"]+)"/.exec(tag)?.[1] ?? null,
        parent: current?.id ?? null,
        text: '',
        score: 0,
        vote: 0,
      }
      // The place of something that is gone has no key.
      if (articles.length === 0 || article.id) articles.push(article)
      around.push(article)
    } else if (tag === '</article>') around.pop()
    else if (tag.startsWith('<output')) current.score = Number(tag.split('>')[1])
    else if (tag.startsWith('<p')) current.text = decode(tag.slice(tag.indexOf('>') + 1))
    else current.vote = tag.includes('up') ? 1 : -1
  }
  return articles
}
