import 'server-only'

import type { AccountAgent } from '@atproto/lex-client'
import type { DidString } from '@atproto/lex'
import { isRecordKeyString, XrpcResponseError } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { delegationTokenProviderFor, SpaceRef } from '@atproto/lex-space'
import { and, asc, eq } from 'drizzle-orm'

import * as de from '@/lexicons/de.ts'

import { agentFor } from './auth/agent.ts'
import type { Session } from './auth/session.ts'
import { db } from './db/client.ts'
import { circles, spaceHints } from './db/schema.ts'
import { forgetSpace, isIndexed, syncSpace } from './index/space.ts'
import { spaces } from './network.ts'

const circleSpace = de.einzelmensch.circles.circle
const CHECK_TIMEOUT = 8000

const granted = Symbol('granted')

/**
 * A circle that the viewer of this request may read. Only `Access` hands these
 * out, and everything that reads circles, threads or counts asks for one.
 */
export type ReadableCircle = typeof circles.$inferSelect & { readonly [granted]: true }

const grant = (circle: typeof circles.$inferSelect): ReadableCircle => ({
  ...circle,
  [granted]: true,
})

/** What one request may see. Answers last for that request and are never shared with another. */
export class Access {
  readonly viewerDid: DidString | null
  #session: Session | null
  #agent: Promise<AccountAgent> | undefined
  #checks = new Map<SpaceRefString, Promise<boolean>>()

  constructor(session: Session | null) {
    this.#session = session
    this.viewerDid = session && session.did
  }

  /** The viewer's session at their PDS, or a 401 for the browser. */
  async agent(): Promise<AccountAgent> {
    if (!this.#session) throw new Response('Sign in first', { status: 401 })
    this.#agent ??= agentFor(this.#session)
    return this.#agent
  }

  /**
   * Drops this request's answers. Call it after changing a private circle, so
   * that the page data sent back with the change includes it.
   */
  recheck(): void {
    this.#checks.clear()
  }

  /** The circle at an address, or null. Never says why not. */
  async circle(ownerDid: DidString, key: string): Promise<ReadableCircle | null> {
    const isPublic = eq(circles.private, false)
    const here = and(eq(circles.ownerDid, ownerDid), eq(circles.key, key))
    const found = db.select().from(circles).where(and(here, isPublic)).get()
    if (found) return grant(found)

    // Asks the space host even about a space that nobody here has heard of:
    // that's how a new member's link works, and unknown and forbidden circles
    // take the same path.
    if (!isRecordKeyString(key)) return null
    const space = new SpaceRef(ownerDid, circleSpace.$spaceType, key).toString()
    return this.#private(space)
  }

  /** Every private circle the viewer can read. */
  async privateCircles(): Promise<ReadableCircle[]> {
    if (!this.viewerDid) return []
    const hints = db.select().from(spaceHints).where(eq(spaceHints.did, this.viewerDid)).all()
    const found = await Promise.all(hints.map(({ space }) => this.#private(space)))
    return found
      .filter((circle) => circle !== null)
      .toSorted((a, b) => a.name.localeCompare(b.name))
  }

  publicCircles(): ReadableCircle[] {
    return db
      .select()
      .from(circles)
      .where(eq(circles.private, false))
      .orderBy(asc(circles.name))
      .all()
      .map(grant)
  }

  async #private(space: SpaceRefString): Promise<ReadableCircle | null> {
    if (!this.viewerDid) return null
    let check = this.#checks.get(space)
    if (!check) {
      check = this.#ask(space)
      this.#checks.set(space, check)
    }
    if (!(await check)) return null
    const circle = db.select().from(circles).where(eq(circles.uri, space)).get()
    return circle ? grant(circle) : null
  }

  /**
   * Asks the space host whether it lets the viewer in right now, and brings the
   * index up to date if it does. A credential from an earlier request would
   * still work after the viewer was removed, so each check gets a new one.
   */
  async #ask(space: SpaceRefString): Promise<boolean> {
    const signal = AbortSignal.timeout(CHECK_TIMEOUT)
    try {
      const reader = spaces.openReader(circleSpace, space, {
        delegationTokenProvider: delegationTokenProviderFor(await this.agent()),
      })
      const { spaceRev = '' } = await reader.authorize({ signal })
      if (!isIndexed(space, spaceRev)) {
        await syncSpace(reader, spaceRev).catch((error: unknown) => {
          console.error('A private circle could not be fully updated:', error)
        })
        // Copying can take a while. The viewer may have been removed meanwhile.
        await reader.authorize({ signal, renew: true })
      }
      db.insert(spaceHints).values({ did: this.viewerDid!, space }).onConflictDoNothing().run()
      return true
    } catch (error) {
      if (error instanceof XrpcResponseError) {
        const isRefusal = error.error === 'SpaceNotFound' || error.error === 'AppNotAuthorized'
        if (isRefusal) {
          db.delete(spaceHints)
            .where(and(eq(spaceHints.did, this.viewerDid!), eq(spaceHints.space, space)))
            .run()
        }
        if (error.error === 'SpaceDeleted') forgetSpace(space)
        if (isRefusal || error.error === 'SpaceDeleted') return false
      }
      // Leaves out the URI, which would name a private circle in the logs.
      console.error('A private circle could not be checked:', error)
      return false
    }
  }
}
