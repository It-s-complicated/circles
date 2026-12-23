import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import type { DidString } from '@atproto/lex'
import { serializeCookie } from '@solidjs/web'
import { and, eq, gt, lt } from 'drizzle-orm'
import { env } from 'virtual:solid-env/server'

import { db } from '../db/client.ts'
import { sessions } from '../db/schema.ts'

export type Session = { did: DidString; kind: 'oauth' | 'dev' }

// Cookies ignore ports, so the name has to be this app's own among local apps.
export const SESSION_COOKIE = 'circles_solid_session'
const MAX_AGE_SECONDS = 60 * 60 * 24 * 14

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export const cookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: env.APP_ORIGIN.startsWith('https:'),
} as const

/** Starts a session and returns its `Set-Cookie` value. */
export function createSession(session: Session): string {
  const token = randomBytes(32).toString('base64url')
  db.delete(sessions).where(lt(sessions.expiresAt, Date.now())).run()
  db.insert(sessions)
    .values({ ...session, tokenHash: hash(token), expiresAt: Date.now() + MAX_AGE_SECONDS * 1000 })
    .run()
  return serializeCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: MAX_AGE_SECONDS })
}

export function findSession(token: string): Session | null {
  const row = db
    .select({ did: sessions.did, kind: sessions.kind })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, Date.now())))
    .get()
  // A database that development also used has sessions nobody signed in for.
  if (row?.kind === 'dev' && !import.meta.env.DEV) return null
  return row ?? null
}

/** Ends a session, and says whether the account is still signed in in another browser. */
export function endSession(token: string): (Session & { signedInElsewhere: boolean }) | null {
  const session = findSession(token)
  if (!session) return null
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hash(token)))
    .run()
  const other = db
    .select({ did: sessions.did })
    .from(sessions)
    .where(
      and(
        eq(sessions.did, session.did),
        eq(sessions.kind, session.kind),
        gt(sessions.expiresAt, Date.now()),
      ),
    )
    .get()
  return { ...session, signedInElsewhere: other !== undefined }
}

/** Signs the account out everywhere, once its PDS no longer accepts the app. */
export function endAllSessions(did: DidString): void {
  db.delete(sessions).where(eq(sessions.did, did)).run()
}
