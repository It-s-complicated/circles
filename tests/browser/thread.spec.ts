import { comeBack, expect, test } from './people.ts'

test('a vote shows at once and is still there after a reload', async ({ as, thread, words }) => {
  const page = await as('hal')
  await page.goto(thread.path)
  const up = page.getByRole('button', { name: words.voteUp(thread.title), exact: true }).first()
  await up.click()
  await expect(up).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(words.score).first()).toHaveText(/^1/)
  await page.waitForLoadState('networkidle')
  await page.reload()
  await expect(up).toHaveAttribute('aria-pressed', 'true')
  await up.click()
  await expect(up).toHaveAttribute('aria-pressed', 'false')
})

test('an answer to a comment appears below it', async ({ as, thread, words }) => {
  const page = await as('tobias')
  await page.goto(thread.path)
  await page.getByLabel(words.comment).fill('First.')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.getByText('First.', { exact: true })).toBeVisible()
  await expect(page.getByLabel(words.comment)).toHaveValue('')

  await page.getByRole('button', { name: /^Reply/ }).click()
  await page.getByLabel(words.reply).fill('Second.')
  await page.getByRole('button', { name: 'Post', exact: true }).last().click()
  const inside = page.getByRole('listitem').getByRole('listitem')
  await expect(inside.filter({ hasText: 'Second.' })).toBeVisible()
  await expect(page.getByLabel(words.reply)).toBeHidden()
})

/** Where the pages of both apps get their data. */
const answers = (url: URL) => /^\/(?:api|_server)\//.test(url.pathname)

test('a draft survives while the server is away', async ({ as, thread, words }) => {
  const page = await as('hal')
  await page.goto(thread.path)
  await page.waitForLoadState('networkidle')
  const field = page.getByLabel(words.comment)
  await field.fill('Not finished yet')
  await page.route(answers, (route) => route.fulfill({ status: 503, body: 'no server' }))
  await comeBack(page)
  const note = page.getByText(words.outdated)
  await expect(note).toBeVisible()
  await expect(page.getByRole('heading', { name: thread.title })).toBeVisible()
  await expect(field).toHaveValue('Not finished yet')

  await page.unroute(answers)
  await comeBack(page)
  await expect(note).toBeHidden()
  await expect(field).toHaveValue('Not finished yet')
})

test('a private thread goes away with the access to it', async ({ as, thread, words }) => {
  const page = await as('hal')
  await page.goto(thread.path)
  await expect(page.getByRole('heading', { name: thread.title })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await thread.removeHal()
  await comeBack(page)
  await expect(page.getByText(words.gone).first()).toBeVisible()
  await expect(page.locator('body')).not.toContainText(thread.id)
  expect(await page.title()).not.toContain(thread.id)
})
