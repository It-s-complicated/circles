import { randomUUID } from 'node:crypto'

import type { APIRequestContext, Page } from '@playwright/test'
import { test as base, expect } from '@playwright/test'

import { places } from '../support.mjs'

export type App = 'solid' | 'effect'
export type Options = { app: App }
export const origins = { solid: 'http://127.0.0.1:3143', effect: 'http://127.0.0.1:3243' }

/** Who the tests sign in, see `sign-in.setup.ts`. */
export const signedIn = ['tobias', 'hal'] as const
export type Name = (typeof signedIn)[number]
export const sessionOf = (app: App, name: Name) => `.playwright/${app}-${name}.json`

/** What each app has printed so far is in here, such as `effect.log`. */
export const logsDir = '.playwright/logs'

/** Things both apps have, by what each of them calls it. */
const words = {
  solid: {
    comment: 'Your comment',
    reply: 'Reply to @tobias.test',
    gone: 'Nothing here for you',
    outdated: "Couldn't refresh this page",
    voteUp: () => 'Vote up',
    score: /^-?\d+$/,
    pages: { feed: '/?feed=public', directory: '/circles', newCircle: '/circles/new' },
  },
  effect: {
    comment: 'Add a comment',
    reply: 'Your reply to tobias.test',
    gone: 'Nothing to see here',
    outdated: 'refresh',
    voteUp: (label: string) => `Vote up: ${label}`,
    score: /^-?\d+ points?$/,
    pages: { feed: '/public', directory: '/circles', newCircle: '/new' },
  },
}

type Fixtures = {
  words: (typeof words)[App]
  /** A page of the app under test, for someone who is signed in there. */
  as: (name: Name) => Promise<Page>
  /** Effect's API, to set things up. Both apps read the same network. */
  api: (name: Name) => Promise<APIRequestContext>
  /** A private circle of Tobias's with Hal in it, and a thread by Tobias. Both names contain `id`. */
  thread: {
    id: string
    title: string
    path: string
    circle: string
    removeHal: () => Promise<void>
  }
}

export const test = base.extend<Fixtures & Options>({
  app: ['solid', { option: true }],
  words: async ({ app }, use) => use(words[app]),
  as: async ({ app, browser }, use) => {
    const contexts: { close: () => Promise<void> }[] = []
    await use(async (name) => {
      const context = await browser.newContext({ storageState: sessionOf(app, name) })
      contexts.push(context)
      return context.newPage()
    })
    await Promise.all(contexts.map((context) => context.close()))
  },
  api: async ({ playwright }, use) => {
    const contexts: APIRequestContext[] = []
    await use(async (name) => {
      const context = await playwright.request.newContext({
        baseURL: origins.effect,
        storageState: sessionOf('effect', name),
        extraHTTPHeaders: { origin: origins.effect, 'sec-fetch-site': 'same-origin' },
      })
      contexts.push(context)
      return context
    })
    await Promise.all(contexts.map((context) => context.dispose()))
  },
  thread: async ({ api, app, as }, use) => {
    const tobias = await api('tobias')
    const send = async (method: string, path: string, data?: unknown) => {
      const response = await tobias.fetch(`/api${path}`, { method, ...(data ? { data } : {}) })
      expect(response.ok(), `${method} ${path} answered ${response.status()}`).toBe(true)
      return response.status() === 204 ? null : response.json()
    }
    // Tests share the network, and nothing here should turn up in another one.
    const id = randomUUID().slice(0, 8)
    const title = `Thread ${id}`
    const circleName = `Bench ${id}`
    const made = await send('POST', '/circles', {
      name: circleName,
      description: 'For trying things out.',
      isPrivate: true,
    })
    const at = places({ ...made, isPrivate: true })
    const { uri } = await send('GET', at.effect)
    await send('PUT', `${at.effect}/members/hal.test`)
    const thread = { title, text: 'What do you make of this?', circle: uri }
    const { author, rkey } = await send('POST', `${at.effect}/threads`, thread)
    const circle = { solid: at.solid, effect: `/c/${made.owner}/${made.key}` }[app]
    await use({
      id,
      title,
      circle,
      path: `${circle}/t/${author}/${rkey}`,
      removeHal: async () => {
        await send('DELETE', `${at.effect}/members/hal.test`)
        // Solid hears of it from the PDS, a moment later.
        const { request } = await as('hal')
        const status = async () => (await request.get(origins[app] + circle)).status()
        await expect.poll(status).toBe(404)
      },
    })
  },
})

export { expect }

/** Goes to another tab and comes back, which makes both apps load what they show again. */
export const comeBack = (page: Page) =>
  page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
      Object.defineProperty(document, 'hidden', { configurable: true, value: state === 'hidden' })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }
  })
