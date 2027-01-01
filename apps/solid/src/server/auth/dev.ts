import 'server-only'

import type { DidString } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import type { PersonName } from '@circles/network/world'
import { devPassword, handleOf, people, peopleElsewhere } from '@circles/network/world'

import { pdsOf } from '../network.ts'
import { oauthClient } from './oauth.ts'

// Signs in as seeded accounts with their public password, for switching between
// them quickly. Only ever imported behind `import.meta.env.DEV`; a test checks
// that production builds don't contain it.

const agents = new Map<DidString, Promise<PasswordSession>>()

export function isSeedUser(name: unknown): name is PersonName {
  return [...people, ...peopleElsewhere].some((person) => person.name === name)
}

export async function signInAsSeedUser(name: PersonName): Promise<DidString> {
  const session = logIn(handleOf(name))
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

async function logIn(identifier: string): Promise<PasswordSession> {
  const { did } = await oauthClient.identityResolver.resolve(identifier)
  const pds = await pdsOf(did)
  if (!pds) throw new Error(`${identifier} isn't on a PDS that this app follows`)
  return PasswordSession.login({ service: pds.internalUrl, identifier, password: devPassword })
}
