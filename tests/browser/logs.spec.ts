import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, logsDir, test } from './people.ts'

// Whoever reads the logs may not be in the circle. The builds log other things
// than the dev servers do, so this has to look at the builds.
test('the logs never name a private circle', async ({ app, api, as, page: visitor, thread }) => {
  const read = () => readFile(join(logsDir, `${app}.log`), 'utf8')
  const failures = async () => (await read()).match(/sign-in failed/gi)?.length ?? 0

  const pages = [thread.circle, thread.path, `${thread.circle}/members`, `${thread.circle}/new`]
  const [owner, member] = [await as('tobias'), await as('hal')]
  for (const path of pages) expect((await owner.goto(path))?.status(), path).toBe(200)
  expect((await member.goto(thread.path))?.status()).toBe(200)
  await thread.removeHal()
  for (const outsider of [member, visitor]) {
    for (const path of pages.slice(0, 2)) {
      expect((await outsider.goto(path))?.status(), path).toBe(404)
    }
  }

  const [key = '', rkey = ''] = [thread.circle, thread.path].map((path) =>
    path.split('/').at(-1)?.replace('!', ''),
  )
  if (app === 'effect') {
    const circle = `/api${thread.circle.replace('/c/', '/circles/')}`
    const inThread = `/api${thread.path.replace('/c/', '/circles/').replace('/t/', '/threads/')}`
    const [tobias, hal] = [await api('tobias'), await api('hal')]
    for (const path of [circle, `${circle}/threads`, `${circle}/members`, inThread]) {
      expect((await tobias.get(path)).status(), path).toBe(200)
      expect((await hal.get(path)).status(), path).toBe(404)
    }
    // Neither a refused request nor one that no route answers.
    expect((await tobias.post(`${circle}/threads`, { data: {} })).status()).toBe(400)
    expect((await tobias.put(`${thread.circle}/nowhere`)).status()).toBe(404)
  }

  // This does get logged. Once it's there, so is everything before it.
  const before = await failures()
  await visitor.goto('/oauth/callback?state=made-up&code=made-up')
  await expect.poll(failures).toBeGreaterThan(before)
  const logs = await read()
  for (const secret of [key, rkey, thread.id]) {
    expect(secret).not.toBe('')
    expect(logs).not.toContain(secret)
  }
})
