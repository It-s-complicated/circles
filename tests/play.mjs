import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'

import { hidden, looksAfter, words } from './rules.ts'
import { decode, eventually, keyOf, places } from './support.mjs'

/** @import { Action, App, Plan, Seen, SeenByAll, Who } from './rules.ts' */

const handles = { owner: 'tobias', first: 'hal', second: 'wren', outsider: 'petra' }

/** Signs in everyone who takes part, and makes a public circle to wait with. */
export async function openTable(apps) {
  const [owner, first, second, outsider, visitor] = await Promise.all(
    [...Object.values(handles), undefined].map(apps.browser),
  )
  const browsers = { owner, first, second, outsider, visitor }
  const bell = await open(owner, false, 'Bell')
  const { body } = await owner.effect.api(`${bell.effect}/threads`, 'POST', {
    title: 'Bell',
    text: 'Always open.',
    circle: bell.uri,
  })
  const forms = `${bell.solid}/t/${body.author}/${body.rkey}`
  await eventually(async () => assert.equal((await owner.solid.page(forms)).status, 200))
  return { browsers, bell: { ...bell, forms } }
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
  const { actions, atOnce, isPrivate } = plan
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
  const together = actions.slice(actions.length - atOnce.length)
  for (const [index, action] of actions.entries()) {
    if (!together.includes(action)) {
      await act(action)
      await settle([action])
    } else if (action === together.at(-1)) {
      await Promise.all(together.map((one, at) => pause(atOnce[at]).then(() => act(one))))
      await settle(together)
    }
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
    /** Uses a form on a thread that is always open, because a locked or hidden one has none. */
    const sendAbout = (thread, form, fields, ...args) => {
      const [, , ownerName, key] = circle.solid.split('/')
      const [author, rkey] = thread.at.split('/')
      const change = () => [{ owner: ownerName, key, author, thread: rkey }, ...args]
      return browser.solid.submit(bell.forms, form, fields, { from: owner.solid, change })
    }

    if (does === 'let in' || does === 'remove') {
      const handle = `${handles[action.whom]}.test`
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
      const title = titleOf(name)
      if (inSolid) await send(`${circle.solid}/new`, 'submitThread', { title, text })
      else {
        await browser.effect.api(`${circle.effect}/threads`, 'POST', {
          title,
          text,
          circle: circle.uri,
        })
      }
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
    } else if (does === 'decide') {
      const { on, takesBack } = action
      const decision = `${takesBack ? 'un' : ''}${action.decision}`
      const subject = things.get(on).uri
      if (inSolid) {
        const post = on === action.thread ? null : subject
        await sendAbout(thread, 'submitModeration', {}, post, decision)
      } else {
        await browser.effect.api(`${path}/moderation`, 'PUT', { subject, action: decision })
      }
    } else {
      const { text, to } = action
      const replyTo = to && things.get(to).uri
      if (inSolid) await sendAbout(thread, 'submitComment', { text }, replyTo)
      else {
        const comment = { text, replyTo, thread: thread.uri }
        await browser.effect.api(`${path}/comments`, 'POST', comment)
      }
    }
  }

  /** Waits until both apps know what was done, and finds what was written. */
  async function settle(done) {
    if (done.some(({ does }) => does !== 'let in' && does !== 'remove')) await catchUp()
    if (isPrivate) await agree(done)
    for (const { does, name, text, thread } of done) {
      if (does === 'thread') {
        const made = (await threadsOf(owner)).find(({ title }) => title === titleOf(name))
        if (made) things.set(name, { uri: made.uri, at: `${made.author.name}/${made.rkey}` })
      } else if (does === 'comment') {
        const path = `${circle.effect}/threads/${things.get(thread).at}`
        const { body, status } = await owner.effect.api(path)
        // Not whatever is new: writing something also brings back what someone wrote before.
        const made = status === 200 && body.comments.find((comment) => comment.text === text)
        if (made) things.set(name, { uri: made.uri })
      }
    }
  }

  // The app that something was done in knows at once. The other one hears of it from the
  // PDS, a few milliseconds later. If they never agree, what they show gets judged.
  async function agree(done) {
    const threads = [...things].filter(([, { at }]) => at).map(([name]) => name)
    const moved = done.flatMap(({ whom }) => (whom ? [browsers[whom]] : []))
    const isAgreed = eventually(async () => {
      const [solid, effect] = await Promise.all([
        Promise.all([
          seeSolid(owner, threads),
          ...moved.map((one) => one.solid.page(circle.solid)),
        ]),
        Promise.all([
          seeEffect(owner, threads),
          ...moved.map((one) => one.effect.api(circle.effect)),
        ]),
      ])
      assert.deepEqual(solid.map(said), effect.map(said))
    }, 3000)
    await isAgreed.catch(() => {})
  }

  async function threadsOf({ effect }) {
    return (await effect.api(`${circle.effect}/threads`)).body.threads
  }

  /**
   * @param {(browser: any, threads: string[]) => Promise<{ seen: Seen, sent: string }>} see
   * @returns {Promise<SeenByAll>}
   */
  async function everyone(see) {
    const threads = [...things].filter(([, { at }]) => at).map(([name]) => name)
    const looking = Object.entries(browsers).map(async ([who, browser]) => [
      who,
      await see(browser, threads),
    ])
    const found = Object.fromEntries(await Promise.all(looking))
    return Object.fromEntries(
      Object.entries(found).map(([who, { seen, sent }]) => {
        const secrets = hiddenFrom(seen, found.owner.seen).filter((secret) => sent.includes(secret))
        return [who, secrets.length > 0 ? { ...seen, 'sent, but not shown': secrets } : seen]
      }),
    )
  }

  /** What tells someone about the things that only the owner still sees. */
  function hiddenFrom(seen, seenByOwner) {
    return Object.entries(seenByOwner ?? {}).flatMap(([name, { comments = {}, text }]) => [
      ...(seen?.[name]?.text === text ? [] : [words(name), titleOf(name)]),
      ...Object.keys(comments)
        .filter((comment) => !seen?.[name]?.comments?.[comment])
        // The key is part of the URI, which also names the author.
        .flatMap((comment) => [words(comment), keyOf(things.get(comment)?.uri ?? comment)]),
    ])
  }

  /** Adds what the circle's list says about the threads, and where that is odd. */
  function withList(listed, threads) {
    const names = listed.map(nameOf)
    const seen = Object.fromEntries(
      threads.map(([name, thread]) => [name, { ...thread, isListed: names.includes(name) }]),
    )
    const strangers = names.filter((name) => !seen[name])
    const pins = names.map((name) => seen[name]?.isPinned ?? false)
    return {
      ...seen,
      ...(strangers.length > 0 && { 'listed, but not there': strangers }),
      ...(pins.lastIndexOf(true) >= pins.indexOf(false) &&
        pins.includes(false) && { 'pinned, but not first': names }),
    }
  }

  function parentOf({ parent }) {
    return parent && (parent === hidden ? hidden : nameOf(parent))
  }

  /** The comments of one thread, apart from those that only say that they are hidden. */
  function withComments(thread, comments) {
    return {
      ...thread,
      comments: Object.fromEntries(
        comments
          .filter((comment) => !isSecret(comment))
          .map(({ key, ...comment }) => [nameOf(key), { ...comment, parent: parentOf(comment) }]),
      ),
      hiddenComments: comments
        .filter(isSecret)
        .map(({ by, text, ...comment }) =>
          [parentOf(comment) ?? 'the thread', by && `written by ${by}`, text]
            .filter(Boolean)
            .join(', '),
        )
        .toSorted(),
    }
  }

  async function seeSolid({ solid }, threads) {
    const page = await solid.page(circle.solid)
    const pages = await Promise.all(
      threads.map(async (name) => [
        name,
        await solid.page(`${circle.solid}/t/${things.get(name).at}`),
      ]),
    )
    const sent = [page.html, ...pages.map(([, { html }]) => html)].join()
    const found = pages.filter(([, { status }]) => status === 200)
    if (page.status !== 200) return { sent, seen: withoutCircle(found) }
    const seen = found.map(([name, { html }]) => {
      const [{ key: _key, parent: _parent, ...thread }, ...comments] = readArticles(html)
      const count = Number(/<h2[^>]*>(\d+) comments?</.exec(html)?.[1] ?? 0)
      const flags = {
        isLocked: / Locked<\/span>/.test(html),
        isPinned: / Pinned<\/span>/.test(html),
      }
      return [name, withComments({ ...thread, ...flags, count }, comments)]
    })
    return { sent, seen: withList(threadsIn(page.html), seen) }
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
      return { sent: JSON.stringify([page, details]), seen: withoutCircle(found) }
    }
    const list = await threadsOf({ effect })
    const seen = found.map(([name, { body }]) => {
      const { comments: count, isLocked, isPinned } = body.thread
      const comments = body.comments.map((comment) => ({
        ...shown(comment),
        key: secretOr(comment.uri),
        parent: comment.parent && secretOr(comment.parent),
      }))
      return [name, withComments({ ...shown(body.thread), isLocked, isPinned, count }, comments)]
    })
    return {
      sent: JSON.stringify([page, list, details]),
      seen: withList(
        list.map(({ uri }) => keyOf(uri)),
        seen,
      ),
    }
  }
}

/** A page's status, or what someone found in the circle. */
const said = ({ seen, status }) => status ?? seen

const isSecret = ({ key }) => key === hidden

const whoIs = (handle) =>
  Object.keys(handles).find((who) => handle === `${handles[who]}.test`) ?? handle

const titleOf = (name) => `About ${name}`

const withoutCircle = (found) =>
  found.length === 0 ? null : { 'reachable without the circle': found.map(([name]) => name) }

const secretOr = (uri) => (uri.startsWith('at://hidden.invalid/') ? hidden : keyOf(uri))

/** What Effect's API says about a thread or comment, as the rules put it. */
const shown = ({ author, isHidden, score, text, vote }) => ({
  by: author && whoIs(author.name),
  text: text ?? '',
  isHidden,
  // Its pages show no votes on what is hidden either, but the API tells the owner.
  score: isHidden ? 0 : score,
  vote: isHidden ? 0 : ({ up: 1, down: -1 }[vote] ?? 0),
})

/** The keys of the threads that a circle's page of Solid's lists, from top to bottom. */
const threadsIn = (html) =>
  html
    .split('<article')
    .slice(1)
    .flatMap((article) => /href="[^"]+\/t\/[^/"]+\/([^"#]+)/.exec(article)?.[1] ?? [])

/** The thread on a page of Solid's and then its comments, with who answers whom from how they are nested. */
function readArticles(html) {
  const articles = []
  const around = []
  for (const [tag] of html.matchAll(
    /<article[^>]*>|<\/article>|<output[^>]*>-?\d+|<p [^>]*whitespace-pre-line[^>]*>[^<]*|aria-label="Vote (?:up|down)" aria-pressed="true"| Hidden<\/span>|title="did:[^"]+">@[^<]+|Hidden by the circle's owner/g,
  )) {
    const current = around.at(-1)
    if (tag.startsWith('<article')) {
      const article = {
        key: / id="([^"]+)"/.exec(tag)?.[1] ?? null,
        parent: current?.key ?? null,
        by: null,
        text: '',
        score: 0,
        vote: 0,
        isHidden: false,
      }
      articles.push(article)
      around.push(article)
    } else if (tag === '</article>') around.pop()
    else if (tag.startsWith('<output')) current.score = Number(tag.split('>')[1])
    else if (tag.startsWith('<p')) current.text = decode(tag.slice(tag.indexOf('>') + 1))
    else if (tag === ' Hidden</span>') current.isHidden = true
    // The first one. A second one is who they answer.
    else if (tag.startsWith('title')) current.by ??= whoIs(tag.split('@').at(-1))
    else if (tag.startsWith('Hidden by')) {
      current.isHidden = true
      current.key ??= hidden
    } else current.vote = tag.includes('up') ? 1 : -1
  }
  // The place of something that is gone has no key.
  return articles.filter(({ key }, index) => index === 0 || key)
}
