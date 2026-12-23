// Runs after every build. Signing in as a seeded person needs no password, so
// that code must not exist outside development. See src/server/auth/dev.ts.
import { glob, readFile } from 'node:fs/promises'

import { SEED_PASSWORD, SEED_USERS } from '../network/seed-data.ts'

const markers = [SEED_PASSWORD, 'seed-data', 'signInAsSeedUser', `"${SEED_USERS[1]}"`]
let files = 0
for await (const file of glob('dist/**/*.{js,css,html,json}')) {
  files += 1
  const code = await readFile(file, 'utf8')
  const found = markers.find((marker) => code.includes(marker))
  if (found) throw new Error(`${file} contains development sign-in code: ${found}`)
}
if (files === 0) throw new Error('There is no build to check')
