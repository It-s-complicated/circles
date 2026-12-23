import 'server-only'

import type { AccountAgent } from '@atproto/lex-client'
import type { DidString } from '@atproto/lex'
import { Client } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { listSpaces, MemberspacePolicyManager, SpaceManager } from '@atproto/lex-space'

import * as de from '@/lexicons/de.ts'

import { db } from './db/client.ts'
import { spaceHints } from './db/schema.ts'

/**
 * Notes which private circles are worth asking about, on sign-in: the ones the
 * account writes in or owns and, for its own, everyone on the member list. The
 * list only decides what gets checked (see access.ts), never what is shown.
 */
export async function discoverSpaces(agent: AccountAgent): Promise<void> {
  const spaceType = de.einzelmensch.circles.circle.$spaceType
  const client = new Client(agent)
  let cursor: string | undefined
  do {
    const page = await client.call(listSpaces, { spaceType, limit: 100, cursor })
    for (const { space } of page.spaces) {
      hint(agent.did, space)
      if (!space.startsWith(`at:space/${agent.did}/`)) continue
      const manager = await SpaceManager.open(agent, space, {
        policies: [MemberspacePolicyManager],
      })
      for await (const { did } of manager.members()) hint(did, space)
    }
    cursor = page.cursor
  } while (cursor)
}

export function hint(did: DidString, space: SpaceRefString): void {
  db.insert(spaceHints).values({ did, space }).onConflictDoNothing().run()
}
