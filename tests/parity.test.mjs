import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

import { circles } from '../packages/network/src/world.ts'
import { decode, keyOf, places, scoresIn, startApps } from './support.mjs'

// Both apps read the same records. What they show should be the same too,
// except where docs/comparison.md says that a decision is still pending.

let apps
before(async () => {
  apps = await startApps(0)
})
after(() => apps?.stop())

/** What owners hid. Nobody signed in here owns the circle it's in. */
const collectHidden = (posts = []) =>
  posts.flatMap((post) => [...(post.hidden ? [post.text] : []), ...collectHidden(post.replies)])
const hidden = circles.flatMap((circle) =>
  circle.threads.flatMap((thread) => collectHidden(thread.replies)),
)

const canRead = (name, { owner, members }) => !members || owner === name || members.includes(name)
/** The texts of comments from the top of a page to the bottom. */
const inOrder = (html, comments) => {
  // The scripts have all texts too, in the order of the data.
  const page = decode(html.replaceAll(/<script.*?<\/script>/gs, ''))
  const place = ({ text }) => page.indexOf(text)
  for (const comment of comments) assert.notEqual(place(comment), -1, comment.text)
  return comments.toSorted((a, b) => place(a) - place(b)).map(({ text }) => text)
}
const sorted = (names) => names.toSorted((a, b) => a.localeCompare(b))

for (const name of [undefined, 'petra', 'rngesus', 'juno', 'tobias']) {
  test(`${name ?? 'a visitor'} finds the same circles in both apps`, async () => {
    const { solid, effect } = await apps.browser(name)
    const expected = circles.filter((circle) => canRead(name, circle)).map((circle) => circle.name)
    const listed = await effect.api('/circles')
    assert.deepEqual(sorted(listed.body.map((circle) => circle.name)), sorted(expected))
    for (const app of [solid, effect]) {
      const { html, status } = await app.page('/circles')
      assert.equal(status, 200)
      const text = decode(html)
      const shown = circles.filter((circle) => text.includes(circle.name))
      assert.deepEqual(sorted(shown.map((circle) => circle.name)), sorted(expected))
    }
  })
}

for (const name of [undefined, 'juno']) {
  test(`${name ?? 'a visitor'} sees the same threads, comments and scores in both apps`, async () => {
    const { solid, effect } = await apps.browser(name)
    const { body: listed } = await effect.api('/circles')
    for (const circle of listed) {
      const at = places(circle)
      const { threads } = (await effect.api(`${at.effect}/threads`)).body
      const seeded = circles.find((other) => other.name === circle.name)
      assert.equal(threads.length, seeded.threads.length)
      const page = await solid.page(at.solid)
      const scores = Object.fromEntries(threads.map((thread) => [thread.rkey, thread.score]))
      assert.deepEqual(scoresIn(page.html), scores, circle.name)

      for (const { author, rkey, title } of threads) {
        const detail = (await effect.api(`${at.effect}/threads/${author.name}/${rkey}`)).body
        const { html } = await solid.page(`${at.solid}/t/${author.name}/${rkey}`)
        const comments = detail.comments.filter(({ isHidden }) => !isHidden)
        const expected = Object.fromEntries(comments.map(({ uri, score }) => [keyOf(uri), score]))
        assert.deepEqual(scoresIn(html), expected, title)
        for (const { text } of comments) assert.ok(decode(html).includes(text), text)
        const { html: other } = await effect.page(
          `/c/${circle.owner}/${circle.key}/t/${author.name}/${rkey}`,
        )
        for (const shown of [html, other]) {
          for (const text of hidden) assert.ok(!decode(shown).includes(text), text)
        }
        for (const sort of ['top', 'new', 'old']) {
          const pages = await Promise.all([
            solid.page(`${at.solid}/t/${author.name}/${rkey}?sort=${sort}`),
            effect.page(`/c/${circle.owner}/${circle.key}/t/${author.name}/${rkey}?sort=${sort}`),
          ])
          const [inSolid, inEffect] = pages.map((shown) => inOrder(shown.html, comments))
          assert.deepEqual(inSolid, inEffect, `${title}, ${sort} first`)
        }
      }
    }
  })
}
