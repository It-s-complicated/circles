import 'server-only'

import type { DidString } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import { env } from 'virtual:solid-env/server'

import { SEED_PASSWORD, SEED_USERS } from '../../../network/seed-data.ts'

// Signs in as seeded accounts with their public password, for switching between
// them quickly. Only ever imported behind `import.meta.env.DEV`; a test checks
// that production builds don't contain it.

const agents = new Map<DidString, Promise<PasswordSession>>()

export function isSeedUser(name: unknown): name is string {
  return SEED_USERS.some((user) => user === name)
}

export async function signInAsSeedUser(name: string): Promise<DidString> {
  const session = logIn(`${name}.test`)
  const { did } = await session
  agents.set(did, session)
  return did
}

export function devAgent(did: DidString): Promise<PasswordSession> {
  let session = agents.get(did)
  if (!session) {
    session = logIn(did)
    agents.set(did, session)
  }
  return session
}

function logIn(identifier: string): Promise<PasswordSession> {
  return PasswordSession.login({ service: env.PDS_URL, identifier, password: SEED_PASSWORD })
}
