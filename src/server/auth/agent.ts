import 'server-only'

import type { AccountAgent } from '@atproto/lex-client'

import { logFailure } from '../log.ts'
import { oauthClient } from './oauth.ts'
import type { Session } from './session.ts'
import { endAllSessions } from './session.ts'

/** A signed-in account's authenticated connection to its own PDS. */
export async function agentFor(session: Session): Promise<AccountAgent> {
  // `import.meta.env.DEV` is a build-time constant, so a production build
  // contains neither this branch nor the module.
  if (import.meta.env.DEV && session.kind === 'dev') {
    const { devAgent } = await import('./dev.ts')
    return devAgent(session.did)
  }
  try {
    return await oauthClient.restore(session.did)
  } catch (error) {
    // The tokens were revoked or ran out: ask the person to sign in again.
    logFailure('An OAuth session could not be restored', error)
    endAllSessions(session.did)
    throw new Response('Sign in first', { status: 401 })
  }
}
