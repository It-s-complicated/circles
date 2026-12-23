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
import { hint } from './discover.ts'
import { forgetSpace, indexVersion, isIndexed, syncSpace } from './index/space.ts'
import { logFailure } from './log.ts'
import { spaces } from './network.ts'

const circleSpace = de.einzelmensch.circles.circle
const CHECK_TIMEOUT = 8000
/** How often to ask again when a circle keeps changing. After that, nobody sees it for now. */
const MAX_ATTEMPTS = 5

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

/** What the space hosts said, and which version of the index that is good for. */
class Answers {
  readonly checks = new Map<SpaceRefString, Promise<boolean>>()
  readonly versions = new Map<SpaceRefString, number>()

  areCurrent(): boolean {
    return [...this.versions].every(([space, version]) => indexVersion(space) === version)
  }
}

/** What one request may see. Answers last for that request and are never shared with another. */
export class Access {
  readonly viewerDid: DidString | null
  #session: Session | null
  #agent: Promise<AccountAgent> | undefined
  #answers = new Answers()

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
    this.#answers = new Answers()
  }

  /**
   * Runs something that reads from the index, and starts over if a private
   * circle changed there meanwhile. Someone removed a moment ago would
   * otherwise get what was written after they left.
   */
  async read<T>(load: () => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const answers = this.#answers
      const result = await load()
      // Another read of this request may have started over already.
      if (answers !== this.#answers) continue
      if (answers.areCurrent()) return result
      this.recheck()
    }
    throw new Error('The index kept changing')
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
    const answers = this.#answers
    let check = answers.checks.get(space)
    if (!check) {
      check = this.#ask(space, answers)
      answers.checks.set(space, check)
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
  async #ask(space: SpaceRefString, answers: Answers): Promise<boolean> {
    const signal = AbortSignal.timeout(CHECK_TIMEOUT)
    try {
      const reader = spaces.openReader(circleSpace, space, {
        delegationTokenProvider: delegationTokenProviderFor(await this.agent()),
      })
      let copied: string | undefined
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const version = indexVersion(space)
        const { spaceRev = '' } = await reader.authorize({ signal, renew: attempt > 0 })
        // The answer may be older than what another request indexed meanwhile.
        if (indexVersion(space) !== version) continue
        // Even if someone's records couldn't be copied, whoever left is gone.
        if (isIndexed(space, spaceRev) || copied === spaceRev) {
          answers.versions.set(space, version)
          hint(this.viewerDid!, space)
          return true
        }
        await syncSpace(reader, spaceRev, signal)
        copied = spaceRev
      }
      throw new Error('The circle kept changing')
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
