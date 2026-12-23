import 'server-only'

import type { AccountAgent } from '@atproto/lex-client'
import type { DidString } from '@atproto/lex'
import { isRecordKeyString, XrpcResponseError } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { delegationTokenProviderFor, SpaceRef } from '@atproto/lex-space'
import { and, asc, eq } from 'drizzle-orm'

import { PRIVATE_KEY_PREFIX } from '@/data/address.ts'
import * as de from '@/lexicons/de.ts'

import { agentFor } from './auth/agent.ts'
import type { Session } from './auth/session.ts'
import { db } from './db/client.ts'
import { circles, spaceHints } from './db/schema.ts'
import { forgetSpace, isIndexed, syncSpace } from './index/space.ts'
import { logFailure } from './log.ts'
import { spaces } from './network.ts'

const circleSpace = de.einzelmensch.circles.circle
const CHECK_TIMEOUT = 8000
/** A circle that changes during every copy can't be shown: someone may just have left it. */
const MAX_COPIES = 3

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
   * Drops this request's answers. A response to a change can carry page data
   * too, and that has to see the change, and access as it is after it.
   */
  recheck(): void {
    this.#checks.clear()
  }

  /** The circle at an address, or null. Never says why not. */
  async circle(ownerDid: DidString, addressKey: string): Promise<ReadableCircle | null> {
    if (!addressKey.startsWith(PRIVATE_KEY_PREFIX)) {
      const isPublic = eq(circles.private, false)
      const here = and(eq(circles.ownerDid, ownerDid), eq(circles.key, addressKey))
      const found = db.select().from(circles).where(and(here, isPublic)).get()
      return found ? grant(found) : null
    }
    // Asks the space host even about a space that nobody here has heard of:
    // that's how a new member's link works, and unknown and forbidden circles
    // take the same path.
    const key = addressKey.slice(PRIVATE_KEY_PREFIX.length)
    if (!isRecordKeyString(key)) return null
    return this.#private(new SpaceRef(ownerDid, circleSpace.$spaceType, key).toString())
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
      let { spaceRev = '' } = await reader.authorize({ signal })
      for (let copies = 0; !isIndexed(space, spaceRev); copies++) {
        if (copies === MAX_COPIES) throw new Error('Still changing')
        const isComplete = await syncSpace(reader, spaceRev, signal)
        // Copying takes a while. Meanwhile the viewer may have been removed, or
        // someone else, whose posts then have to go too.
        const copied = spaceRev
        spaceRev = (await reader.authorize({ signal, renew: true })).spaceRev ?? ''
        // Whoever left is gone from the index, and that's enough to show the rest.
        if (!isComplete && spaceRev === copied) break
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
      logFailure('A private circle could not be checked', error)
      return false
    }
  }
}
