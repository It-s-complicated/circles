import 'server-only'

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DidString } from '@atproto/lex'
import { asStringFormat, XrpcResponseError } from '@atproto/lex'
import type { AccountAgent } from '@atproto/lex-client'
import type { NotifyRegistration, SpaceRefString } from '@atproto/lex-space'
import { delegationTokenProviderFor } from '@atproto/lex-space'
import { SpaceRef } from '@atproto/syntax'
import { and, eq } from 'drizzle-orm'
import * as v from 'valibot'
import { env } from 'virtual:solid-env/server'

import * as de from '@/lexicons/de.ts'

import { db } from '../db/client.ts'
import { spaceMembers, spaces } from '../db/schema.ts'
import { spaces as readers } from '../network.ts'

// Space hosts tell this app when a private circle changes. As long as one does
// and nothing changed, the copy of its member list in the index says who may
// read it. Only kept in memory: after a restart, everything gets asked again.

/**
 * How long a yes counts without asking again, at most. A registration lasts for
 * ten minutes, and this one starts counting before the host does.
 */
const TRUST = 9 * 60 * 1000
/**
 * For one answer of a space host. One that can't reach this server gets asked
 * twice, and every page waits for all the circles of the viewer.
 */
const HOST_TIMEOUT = 3000

const circleSpace = de.einzelmensch.circles.circle

/** Where space hosts reach this server. A PDS only calls hosts that have a name. */
const endpoint = asStringFormat(env.APP_ORIGIN.replace('//127.0.0.1', '//localhost'), 'uri')

type Watch = {
  /** When the registration at the space host runs out. */
  until: number
  registeredBy: DidString | null
  /** The newest revision that the space host spoke of. */
  newest: string
  /** What this app changed in the space, and how much of it the last answer came after. */
  writes: number
  writesSeen: number
  /** After the host couldn't reach this server, when to try that again. */
  retryAt: number
}

const watches = new Map<string, Watch>()

/**
 * When each account last got a yes with its own session. Someone who signed this
 * app out at their PDS doesn't get one, however alive the circle is for others.
 */
const letIn = new Map<DidString, number>()

function watchOf(space: string): Watch {
  let watch = watches.get(space)
  if (!watch) {
    watch = { until: 0, registeredBy: null, newest: '', writes: 0, writesSeen: 0, retryAt: 0 }
    watches.set(space, watch)
  }
  return watch
}

let sweptAt = 0

/** Frees what has run out, now and then. It has no say any more either way. */
function sweep(): void {
  const now = Date.now()
  if (sweptAt + TRUST > now) return
  sweptAt = now
  for (const [did, at] of letIn) if (at + TRUST <= now) letIn.delete(did)
  for (const [space, { retryAt, until }] of watches) {
    if (Math.max(until, retryAt) <= now) watches.delete(space)
  }
}

/** Whether the index is up to date with a space, and lists the account as a reader. */
export function isKnownReader(space: SpaceRefString, did: DidString): boolean {
  const watch = watches.get(space)
  if (!watch || watch.until <= Date.now() || watch.writesSeen !== watch.writes) return false
  if ((letIn.get(did) ?? 0) + TRUST <= Date.now()) return false
  const indexed = db.select().from(spaces).where(eq(spaces.uri, space)).get()
  if (!indexed || indexed.revision < watch.newest) return false
  if (SpaceRef.parse(space).spaceDid === did) return true
  const isMember = and(eq(spaceMembers.space, space), eq(spaceMembers.did, did))
  return db.select().from(spaceMembers).where(isMember).get() !== undefined
}

export function noteLetIn(did: DidString): void {
  letIn.set(did, Date.now())
}

/** Makes the next request ask, once this app wrote to a space or changed its members. */
export function noteWrite(space: SpaceRefString): void {
  watchOf(space).writes++
}

/**
 * Opens a space for asking its host whether someone may read it. That also asks
 * to be told about changes, unless someone else's visit already did.
 */
export function openWatched(space: SpaceRefString, agent: AccountAgent) {
  const { did } = agent
  let registration: NotifyRegistration | undefined
  const reader = readers.openReader(circleSpace, space, {
    delegationTokenProvider: delegationTokenProviderFor(agent),
    notifyRegistrationProvider: async () => registration,
  })

  /** Gets a new answer. Returns the space's revision, or throws the refusal. */
  async function authorize(options: { renew: boolean; signal: AbortSignal }): Promise<string> {
    sweep()
    const watch = watchOf(space)
    const { retryAt, until, writes } = watch
    const askedAt = Date.now()
    registration =
      Math.max(until, retryAt) > askedAt ? undefined : { endpoint, token: tokenFor(space, did) }
    const isRegistering = registration !== undefined
    const ask = () => {
      const signal = AbortSignal.any([options.signal, AbortSignal.timeout(HOST_TIMEOUT)])
      return reader.authorize({ ...options, signal })
    }
    let credential
    try {
      credential = await ask()
      if (isRegistering) {
        watch.until = Math.min(credential.renewAt * 1000, askedAt + TRUST)
        watch.registeredBy = did
      }
    } catch (error) {
      if (error instanceof XrpcResponseError && error.error !== 'RegistrationNotConfirmed') {
        // With a refusal, the host also drops the registration of whoever asked.
        const wasTheirs = watch.registeredBy === null || watch.registeredBy === did
        if (wasTheirs || error.error !== 'SpaceNotFound') watches.delete(space)
        throw error
      }
      if (!isRegistering) throw error
      watch.retryAt = Date.now() + TRUST
      registration = undefined
      credential = await ask()
    }
    const { spaceRev = '' } = credential
    if (spaceRev > watch.newest) watch.newest = spaceRev
    watch.writesSeen = Math.max(watch.writesSeen, writes)
    return spaceRev
  }

  return { reader, authorize }
}

const secret = randomBytes(32)

/**
 * Proves that a call comes from the host that got it. One per account: a host
 * drops the registration of someone it refuses, which must not be anyone else's.
 */
function tokenFor(space: string, did: string): string {
  const proof = createHmac('sha256', secret).update(`${did} ${space}`).digest('base64url')
  return `${did} ${proof}`
}

function isOurs({ space, token }: { space: string; token: string }): boolean {
  const expected = Buffer.from(tokenFor(space, token.split(' ')[0]!))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

const Confirmation = v.object({ space: v.string(), token: v.string(), challenge: v.string() })
const Notification = v.object({
  space: v.string(),
  token: v.string(),
  update: v.object({ $type: v.string(), spaceRev: v.optional(v.string()) }),
})

// The same for everything that doesn't fit, so that nobody can try out addresses.
const refuse = () => Response.json({ error: 'InvalidRequest' }, { status: 400 })

/** `com.atproto.space.confirmRegistration`: did this app ask to be told? */
export async function confirmRegistration(request: Request): Promise<Response> {
  const body = v.safeParse(Confirmation, await request.json().catch(() => null))
  if (!body.success || !isOurs(body.output)) return refuse()
  return Response.json({ challenge: body.output.challenge })
}

/**
 * `com.atproto.space.notifySpaceUpdate`: something changed. Copies nothing, as
 * that takes someone who may read it. The next one who asks brings it.
 */
export async function receiveUpdate(request: Request): Promise<Response> {
  const body = v.safeParse(Notification, await request.json().catch(() => null))
  if (!body.success || !isOurs(body.output)) return refuse()
  const { space, update } = body.output
  const { $type, spaceRev } = update
  const isWrite = $type.startsWith('com.atproto.space.defs#repo') && spaceRev !== undefined
  if (isWrite) {
    const watch = watches.get(space)
    if (watch && spaceRev > watch.newest) watch.newest = spaceRev
    return Response.json({})
  }
  // It was deleted, or the registration ran out. Refusing that notice ends it for good.
  watches.delete(space)
  return $type.endsWith('#registrationExpired') ? refuse() : Response.json({})
}
