import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { expect, test } from './people.ts'

/** Every kind of page, for Tobias, who owns the circle. */
const kinds = [
  'home',
  'feed',
  'directory',
  'circle',
  'thread',
  'members',
  'new thread',
  'new circle',
  'comparison',
] as const

/** Complaints from the page itself, such as a script that failed or a style that wasn't allowed. */
function listen(page: Page): string[] {
  const complaints: string[] = []
  page.on('pageerror', (error) => complaints.push(String(error)))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) complaints.push(message.text())
  })
  return complaints
}

for (const kind of kinds) {
  test(`the ${kind} page works on a small phone, for everyone`, async ({ as, thread, words }) => {
    const page = await as('tobias')
    const complaints = listen(page)
    await page.setViewportSize({ width: 320, height: 640 })
    const path = {
      home: '/',
      feed: words.pages.feed,
      directory: words.pages.directory,
      circle: thread.circle,
      thread: thread.path,
      members: `${thread.circle}/members`,
      'new thread': `${thread.circle}/new`,
      'new circle': words.pages.newCircle,
      comparison: '/solid-and-effect',
    }[kind]
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      const response = await page.goto(path)
      expect(response?.status()).toBe(200)
      await page.waitForLoadState('networkidle')
      const width = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(width, 'It scrolls sideways').toBeLessThanOrEqual(320)
      const { violations } = await new AxeBuilder({ page }).analyze()
      const found = violations.map(({ help, id, nodes }) => `${id}: ${help} at ${nodes[0]?.html}`)
      expect(found, `In ${colorScheme} mode`).toEqual([])
    }
    expect(complaints).toEqual([])
  })
}

test('following a link opens the page and says so to screen readers only', async ({
  app,
  as,
  thread,
}) => {
  const page = await as('tobias')
  const complaints = listen(page)
  await page.goto(thread.circle)
  await page.waitForLoadState('networkidle')
  await page.getByRole('link', { name: thread.title, exact: true }).click()
  await expect(page.getByRole('heading', { name: thread.title, level: 1 })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe(new URL(thread.path, page.url()).pathname)
  await page.waitForLoadState('networkidle')
  // Effect UI announces a page in an element of one pixel. Solid's router announces nothing.
  const announced = page.locator('[aria-live]').filter({ hasText: await page.title() })
  await expect
    .poll(() => announced.evaluateAll((found) => found.map(({ clientHeight }) => clientHeight)))
    .toEqual(app === 'effect' ? [1] : [])
  expect(complaints).toEqual([])
})
