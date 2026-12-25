import 'server-only'

import type { DidString } from '@atproto/lex'
import { isDidString, isHandleString } from '@atproto/lex'
import { and, eq, gt, inArray } from 'drizzle-orm'

import { oauthClient } from './auth/oauth.ts'
import { db } from './db/client.ts'
import { handles } from './db/schema.ts'

const MAX_AGE = 24 * 60 * 60 * 1000

/** Someone as the pages show them. The handle is null when it doesn't resolve back to the account. */
export type Person = { did: DidString; handle: string | null }

/** Looks up handles, from the index where they are recent. */
export async function people(dids: Iterable<DidString>): Promise<(did: DidString) => Person> {
  const wanted = [...new Set(dids)]
  const recent = db
    .select()
    .from(handles)
    .where(and(inArray(handles.did, wanted), gt(handles.resolvedAt, Date.now() - MAX_AGE)))
    .all()
  const known = new Map(recent.map(({ did, handle }) => [did, handle]))
  await Promise.all(
    wanted
      .filter((did) => !known.has(did))
      .map(async (did) => {
        const person = await findPerson(did)
        if (person?.handle) known.set(did, person.handle)
      }),
  )
  return (did) => ({ did, handle: known.get(did) ?? null })
}

/** Finds an account by handle or DID. */
export async function findPerson(identifier: string): Promise<Person | null> {
  const known = db.select().from(handles).where(eq(handles.handle, identifier)).get()
  if (known && known.resolvedAt > Date.now() - MAX_AGE) return known
  return lookUp(identifier, { noCache: false })
}

/** Looks someone's handle up again, once their PDS says that it changed. */
export async function refreshPerson(did: DidString): Promise<void> {
  db.delete(handles).where(eq(handles.did, did)).run()
  await lookUp(did, { noCache: true })
}

/** The OAuth client has a cache of its own, where answers stay for an hour. */
async function lookUp(identifier: string, options: { noCache: boolean }): Promise<Person | null> {
  if (!isDidString(identifier) && !isHandleString(identifier)) return null
  try {
    const { did, handle } = await oauthClient.identityResolver.resolve(identifier, options)
    if (handle === 'handle.invalid') return { did, handle: null }
    const row = { did, handle, resolvedAt: Date.now() }
    db.insert(handles).values(row).onConflictDoUpdate({ target: handles.did, set: row }).run()
    return row
  } catch {
    return null
  }
}

/**
 * The account that has a handle right now. For giving someone access: a handle
 * from yesterday may belong to somebody else today.
 */
export async function currentDid(handle: string): Promise<DidString | null> {
  if (!isHandleString(handle)) return null
  try {
    const found = await oauthClient.identityResolver.resolve(handle, { noCache: true })
    return found.handle === handle.toLowerCase() ? found.did : null
  } catch {
    return null
  }
}

/** The account a URL names, by handle or DID. */
export async function didFromUrl(identifier: string): Promise<DidString | null> {
  if (isDidString(identifier)) return identifier
  const person = await findPerson(identifier)
  return person && person.did
}
