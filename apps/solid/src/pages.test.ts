import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import type { IncomingMessage } from 'node:http'
import { request } from 'node:http'
import { text } from 'node:stream/consumers'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Network } from '@circles/network/network'
import { startNetwork } from '@circles/network/network'
import { seed } from '@circles/network/seed'
import type { PersonName } from '@circles/network/world'
import { circles } from '@circles/network/world'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

// Requests whole pages from a running app, as a browser would.

const APP = 'http://127.0.0.1:3130'
const CIRCLE = 'Maple Street Supper Club'
const seeded = circles.find(({ name }) => name === CIRCLE)!
const secrets = [CIRCLE, 'at:space/', ...seeded.threads.map(({ title }) => title.slice(0, 20))]

let dataDir: string
let network: Network
let app: ChildProcess
/** What the app says when somebody's handle doesn't exist. One test asks for one. */
const UNKNOWN_HANDLE =
  'An account that wants to sign in could not be looked up: HandleResolverError'
let unknownHandles = 0
const cookies = new Map<PersonName | null, string>()

async function get(user: PersonName | null, path: string) {
  const response = await fetch(`${APP}${path}`, {
    headers: { cookie: cookies.get(user) ?? '' },
    redirect: 'manual',
  })
  return { status: response.status, headers: response.headers, html: await response.text() }
}

const post = (path: string, body: Record<string, string>, site = 'same-origin') =>
  fetch(`${APP}${path}`, {
    method: 'POST',
    headers: { 'sec-fetch-site': site },
    body: new URLSearchParams(body),
    redirect: 'manual',
  })

/** Opens a page of the PDS, which only answers browsers that follow a link. `fetch` can't pass for one. */
async function navigate(url: string): Promise<string> {
  const headers = {
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'cross-site',
  }
  const [response]: IncomingMessage[] = await once(request(url, { headers }).end(), 'response')
  return text(response!)
}

/** The address of the private circle, and of a thread in it. */
let circle: string
let thread: string

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'circles-pages-'))
  // The app isn't told about the second one.
  network = await startNetwork({ dataDir, plcPort: 3132, pdsPort: 3131, secondPdsPort: 3133 })
  await seed(network)
  // Next to a running `pnpm dev`, so with a cache of its own.
  const flags = ['--host', '127.0.0.1', '--port', '3130', '--strictPort', '--bypass-lock']
  app = spawn('vp', ['dev', ...flags], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      APP_ORIGIN: APP,
      PDS_URL: network.pdsUrl,
      PLC_URL: network.plcUrl,
      DATABASE_PATH: join(dataDir, 'index.db'),
      LOCAL_NETWORK: 'true',
      VITE_CACHE_DIR: join(dataDir, 'vite'),
    },
  })
  createInterface(app.stderr!).on('line', (line) => {
    if (line === UNKNOWN_HANDLE) unknownHandles += 1
    else console.error(line)
  })
  await vi.waitFor(
    async () => {
      const response = await fetch(`${APP}/api/health`)
      if (!response.ok) throw new Error('Not ready')
    },
    { timeout: 20_000, interval: 200 },
  )

  for (const user of ['odessa', 'juno', 'petra'] as const) {
    const response = await post('/oauth/dev', { user, returnTo: '/' })
    cookies.set(
      user,
      response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; '),
    )
  }
  const home = await get('odessa', '/')
  thread = /href="(\/c\/odessa\.test\/[^/"]+\/t\/[^"#]+)"/.exec(home.html)![1]!
  circle = thread.split('/t/')[0]!
}, 60_000)

afterAll(async () => {
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit')
  }
  await network.close()
  await rm(dataDir, { recursive: true })
})

const pages = () => [circle, `${circle}?sort=top`, `${circle}/new`, `${circle}/members`, thread]

describe('pages of a private circle', () => {
  it('open for its owner', async () => {
    for (const page of pages()) {
      const { status, html } = await get('odessa', page)
      expect([page, status]).toEqual([page, 200])
      expect(html).toContain(CIRCLE)
    }
  })

  it('only name their kind in the head, which outlives the visit', async () => {
    const names = ['Circle', 'Circle', 'New thread', 'Members', 'Thread']
    for (const [index, page] of pages().entries()) {
      const { html } = await get('odessa', page)
      // Without the data for the page itself, which only its reader gets.
      const head = html.split('</head>')[0]!.replaceAll(/<script[\s\S]*?<\/script>/g, '')
      expect(head).toMatch(new RegExp(`<title[^>]*>${names[index]} · Circles</title>`))
      expect(head).not.toContain('og:title')
      for (const secret of [CIRCLE, seeded.threads[0]!.title]) expect(head).not.toContain(secret)
    }
  })

  it('open for a member, except the member list', async () => {
    expect((await get('juno', thread)).status).toBe(200)
    const members = await get('juno', `${circle}/members`)
    expect(members.status).toBe(404)
    expect(members.html).not.toContain('milo.test')
  })

  it.each(['petra', null] as const)('are not found for %s, like any unknown page', async (user) => {
    const unknown = await get(user, `${circle.slice(0, -4)}2222`)
    expect(unknown.status).toBe(404)
    for (const page of pages()) {
      const { status, html } = await get(user, page)
      expect([page, status]).toEqual([page, 404])
      for (const secret of secrets) expect(html).not.toContain(secret)
    }
    for (const page of ['/', '/?feed=public', '/?sort=top', '/circles']) {
      const { status, html } = await get(user, page)
      expect(status).toBe(200)
      for (const secret of secrets) expect(html).not.toContain(secret)
    }
  })

  it('are never stored by browsers or proxies', async () => {
    for (const page of ['/', '/circles', circle]) {
      const { headers } = await get('odessa', page)
      expect(headers.get('cache-control')).toBe('private, no-store')
      expect(headers.get('referrer-policy')).toBe('same-origin')
    }
  })
})

it('names a public circle and its threads, also in previews of links', async () => {
  const { html: list } = await get(null, '/circles')
  const [, path] = /href="(\/c\/juno\.test\/[^"]+)"/.exec(list)!
  const { html } = await get(null, path!)
  expect(html).toMatch(/<title[^>]*>Night Sky Watchers · Circles<\/title>/)
  expect(html).toMatch(/<meta[^>]*og:title[^>]*Night Sky Watchers/)
  expect(html).toMatch(/<meta[^>]*og:description[^>]*Naked eyes/)
  const [, inside] = /href="(\/c\/juno\.test\/[^"]+\/t\/[^"#]+)"/.exec(html)!
  const { html: open } = await get(null, inside!)
  expect(open).toMatch(/<title[^>]*>[^<]+ · Night Sky Watchers<\/title>/)
})

it('never suggests that a new circle is public', async () => {
  const { html } = await get('odessa', '/circles/new')
  const choices = html.match(/<input[^>]+type="radio"[^>]*>/g)
  expect(choices).toHaveLength(2)
  for (const choice of choices!) {
    expect(choice).toContain('required')
    expect(choice).not.toContain('checked')
  }
})

describe('sign-in', () => {
  it('refuses forms that other sites post', async () => {
    for (const path of ['/oauth/dev', '/oauth/sign-in', '/oauth/sign-up', '/oauth/sign-out']) {
      const response = await post(path, { user: 'odessa', handle: 'odessa.test' }, 'cross-site')
      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(response.headers.getSetCookie()).toEqual([])
    }
  })

  it('leads to the PDS, and only returns to this site', async () => {
    const signIn = await post('/oauth/sign-in', { handle: 'odessa.test', returnTo: '/circles' })
    expect(signIn.headers.get('location')).toMatch('http://localhost:3131/oauth/authorize?')
    const signUp = await post('/oauth/sign-up', { returnTo: '/' })
    const signUpPage = await navigate(signUp.headers.get('location')!)
    expect(signUpPage).toMatch(/promptMode\W+create\W/)
    expect(signUpPage).toMatch(/inviteCodeRequired\W+false\W/)
    for (const returnTo of [
      '//example.com',
      '/\\example.com',
      '/\t/example.com',
      'https://example.com',
    ]) {
      const elsewhere = await post('/oauth/dev', { user: 'petra', returnTo })
      expect([returnTo, elsewhere.headers.get('location')]).toEqual([returnTo, '/'])
    }
  })

  it('refuses people from a PDS that the app does not follow', async () => {
    const response = await post('/oauth/sign-in', { handle: 'zoe.elsewhere', returnTo: '/' })
    const location = response.headers.get('location')
    expect(location).toMatch('/sign-in?error=elsewhere')
    expect((await get(null, location!)).html).toContain('t read that account')
  })

  it('explains when a handle does not exist', async () => {
    const response = await post('/oauth/sign-in', { handle: 'nobody.test', returnTo: '/' })
    expect(response.headers.get('location')).toMatch('/sign-in?error=sign-in')
    await vi.waitFor(() => expect(unknownHandles).toBe(1))
  })
})
