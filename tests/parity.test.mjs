import assert from 'node:assert/strict'
import { test } from 'node:test'

// Run against both seeded development servers. The two apps use different
// development sign-ins, but a visitor and an owner should see the same behavior.
const apps = [
  {
    name: 'Solid',
    origin: 'http://127.0.0.1:3100',
    signIn: '/oauth/dev',
    fields: { user: 'rngesus', returnTo: '/' },
    publicCircle: 'Pocket Projects',
    privateCircle: 'The Back Room',
  },
  {
    name: 'Effect',
    origin: 'http://127.0.0.1:3200',
    signIn: '/dev/sign-in',
    fields: { handle: 'rngesus.test' },
    publicCircle: 'Tiny Tools',
    privateCircle: 'Back Room',
  },
]

for (const app of apps) {
  test(`${app.name} shows a private circle to its owner and hides it from visitors`, async () => {
    const directory = async (cookie = '') => {
      const response = await fetch(app.origin + '/circles', {
        headers: { cookie },
        redirect: 'error',
      })
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.ok(html.includes(app.publicCircle), 'Expected the seeded public circle')
      return html
    }

    assert.ok(!(await directory()).includes(app.privateCircle), 'Private circle visible to visitor')
    const response = await fetch(app.origin + app.signIn, {
      method: 'POST',
      headers: { origin: app.origin, 'sec-fetch-site': 'same-origin' },
      body: new URLSearchParams(app.fields),
      redirect: 'manual',
    })
    assert.equal(response.status, 303)
    const cookie = response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ')
    assert.ok(cookie, 'Expected a session cookie')
    assert.ok((await directory(cookie)).includes(app.privateCircle), 'Owner cannot see their circle')
    assert.ok(!(await directory()).includes(app.privateCircle), 'Private circle cached across viewers')
  })
}
