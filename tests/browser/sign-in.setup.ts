import { expect, test as setup } from '@playwright/test'

import { origins, sessionOf, signedIn } from './people.ts'

// The whole way through the PDS, as in production. The other tests start from here.
for (const app of ['solid', 'effect'] as const) {
  for (const name of signedIn) {
    setup(`${name} signs in to ${app}`, async ({ page }) => {
      await page.goto(`${origins[app]}/sign-in`)
      const handle = page.locator('input[name=handle]')
      await handle.fill(`${name}.test`)
      await handle.press('Enter')
      await page.locator('input[type=password]').fill('circles-dev')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.getByRole('button', { name: 'Authorize' }).click()
      await page.waitForURL(`${origins[app]}/`)
      await expect(page.getByText(`${name}.test`).first()).toBeVisible()
      await page.context().storageState({ path: sessionOf(app, name) })
    })
  }
}
