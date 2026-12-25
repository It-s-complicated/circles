import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { launch } from '../packages/network/src/launch.ts'
import { handleOf } from '../packages/network/src/world.ts'

/**
 * Both apps on one temporary, seeded network, next to a running `pnpm dev`.
 * Test files run at the same time, so each picks its own `slot` of ports:
 * parity 0, interop 1, rules 2, browser 3, at once 4 and elsewhere 5. `isBuilt` runs what
 * `pnpm build` made, which has no development sign-in. `logsDir` keeps what they print.
 * `secondPdsPort` starts a second PDS there, which both apps follow. Lines for which
 * `isExpected` answers true don't show up in the test's output.
 *
 * @param {number} slot
 * @param {{ isBuilt?: boolean, logsDir?: string, secondPdsPort?: number, isExpected?: (line: string) => boolean }} [options]
 */
export async function startApps(
  slot,
  { isBuilt = false, logsDir, secondPdsPort, isExpected } = {},
) {
  const directory = await mkdtemp(join(tmpdir(), 'circles-shared-'))
  const running = await launch({
    dataDir: directory,
    cacheDir: join(directory, 'vite'),
    pdsPort: 3340 + slot * 2,
    plcPort: 3341 + slot * 2,
    secondPdsPort,
    isBuilt,
    logsDir,
    isExpected,
    apps: [
      { name: 'solid', port: 3140 + slot },
      { name: 'effect', port: 3240 + slot },
    ],
  })
  return {
    directory,
    network: running.network,
    browser: (name) => openBrowser(name, 3140 + slot, 3240 + slot),
    async stop() {
      await running.close()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

/** Someone's browser, signed in to both apps. Without a name, a visitor. */
async function openBrowser(name, solidPort, effectPort) {
  const solid = `http://127.0.0.1:${solidPort}`
  const effect = `http://127.0.0.1:${effectPort}`
  const cookies = { [solid]: '', [effect]: '' }
  const request = (origin, path, init = {}) =>
    fetch(origin + path, {
      redirect: 'manual',
      ...init,
      headers: {
        origin,
        'sec-fetch-site': 'same-origin',
        cookie: cookies[origin],
        ...init.headers,
      },
    })
  const signIn = async (origin, path, fields) => {
    const response = await request(origin, path, {
      method: 'POST',
      body: new URLSearchParams(fields),
    })
    assert.equal(response.status, 303, `${name} could not sign in at ${origin}`)
    cookies[origin] = response.headers
      .getSetCookie()
      .map((entry) => entry.split(';')[0])
      .join('; ')
  }
  if (name) {
    await signIn(solid, '/oauth/dev', { user: name, returnTo: '/' })
    await signIn(effect, '/dev/sign-in', { handle: handleOf(name) })
  }

  const page = async (origin, path) => {
    const response = await request(origin, path)
    return { status: response.status, html: await response.text() }
  }
  return {
    origins: { solid, effect },
    solid: {
      page: (path) => page(solid, path),
      /**
       * Sends the form on a page whose action starts with `action`, as a browser without JavaScript would.
       * The form can come `from` someone else's page, and `change` can put other arguments in it.
       */
      async submit(path, action, fields = {}, { matching = '', from, change } = {}) {
        const { html } = await (from ? from.page(path) : page(solid, path))
        const forms = [...html.matchAll(/<form[^>]*action="(\/_server\/[^"]+)"/g)].map(([, url]) =>
          decode(url),
        )
        const target = forms.find(
          (url) =>
            url.startsWith(`/_server/${action}-`) && decodeURIComponent(url).includes(matching),
        )
        assert.ok(target, `There is no ${action} form on ${path}`)
        const url = new URL(solid + target)
        if (change) {
          const args = change(JSON.parse(url.searchParams.get('args')))
          url.searchParams.set('args', JSON.stringify(args))
        }
        const headers = {
          origin: solid,
          referer: solid + path,
          cookie: cookies[solid],
          'content-type': 'application/x-www-form-urlencoded',
          'sec-fetch-site': 'same-origin',
          // Without it, Solid answers a script instead of a browser. `fetch` can't send it.
          'sec-fetch-mode': 'navigate',
        }
        const sent = httpRequest(url, { method: 'POST', headers })
        sent.end(new URLSearchParams(fields).toString())
        const [response] = await once(sent, 'response')
        response.resume()
        // 302 leads to what was made, 303 back to the form.
        assert.ok(
          [302, 303].includes(response.statusCode),
          `${action} answered ${response.statusCode}`,
        )
        return response.headers.location
      },
    },
    effect: {
      page: (path) => page(effect, path),
      async api(path, method = 'GET', body) {
        const response = await request(effect, `/api${path}`, {
          method,
          ...(body && {
            body: JSON.stringify(body),
            headers: { 'content-type': 'application/json' },
          }),
        })
        const text = await response.text()
        return { status: response.status, body: text ? JSON.parse(text) : null }
      },
    },
  }
}

/** Solid marks private keys in an address with a `!`. Effect doesn't. */
export const places = (circle) => ({
  solid: `/c/${circle.owner}/${circle.isPrivate ? '!' : ''}${circle.key}`,
  effect: `/circles/${circle.owner}/${circle.key}`,
})

export const keyOf = (uri) => uri.split('/').at(-1)

/** The scores on a page of Solid's by record key: a circle's threads, or a thread's comments. */
export function scoresIn(html) {
  const scores = {}
  for (const article of html.split('<article').slice(1)) {
    const key =
      /^[^>]* id="([^"]+)"/.exec(article)?.[1] ??
      /href="[^"]+\/t\/[^/"]+\/([^"#]+)/.exec(article)?.[1]
    const score = /<output[^>]*>(-?\d+)/.exec(article)?.[1]
    if (key && score !== undefined) scores[key] = Number(score)
  }
  return scores
}

export const decode = (html) =>
  html
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/** The other app hears of a change from the PDS, which takes a moment. */
export async function eventually(check, patience = 15_000) {
  const deadline = Date.now() + patience
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
}
