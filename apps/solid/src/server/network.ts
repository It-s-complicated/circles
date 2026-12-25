import 'server-only'

import type { DidString } from '@atproto/lex'
import { createDidResolver, DidError, extractAtprotoData } from '@atproto-labs/did-resolver'
import { createSafeFetch } from '@atproto-labs/fetch-node'
import { Spaces } from '@atproto/lex-space'
import { env } from 'virtual:solid-env/server'

/**
 * For hosts that other people's DID documents name. It refuses private and
 * loopback addresses, except on a local network, where everything is there.
 */
export const safeFetch: typeof fetch = env.LOCAL_NETWORK
  ? (input, init) => fetch(input, init)
  : createSafeFetch({ responseMaxSize: 64 * 1024 * 1024, timeout: 30_000 })

export const didResolver = createDidResolver({ plcDirectoryUrl: env.PLC_URL, safeFetch })

/** Opens private circles, sharing one DID cache. */
export const spaces = new Spaces({ didResolver, safeFetch })

export type Pds = {
  /** Where browsers and DID documents have it. */
  url: string
  /** Where this server reaches it. */
  internalUrl: string
}

export const ownPds: Pds = { url: env.PDS_URL, internalUrl: env.PDS_INTERNAL_URL ?? env.PDS_URL }

/** The PDSes that this app follows: it reads their public repos, and their people can sign in. */
export const followedPdses: Pds[] = [
  ownPds,
  ...env.OTHER_PDS_URLS.map((url) => ({ url, internalUrl: url })),
]

/**
 * The PDS that has an account, if this app follows it. The account's DID document
 * decides, so no PDS can speak for somebody else's people. It's looked up each time: the
 * cache keeps answers for an hour, and people move.
 */
export async function pdsOf(did: DidString): Promise<Pds | null> {
  try {
    const { pds } = extractAtprotoData(await didResolver.resolve(did, { noCache: true }))
    const url = pds?.serviceEndpoint
    const origin = url && URL.canParse(url) ? new URL(url).origin : null
    return followedPdses.find((followed) => followed.url === origin) ?? null
  } catch (error) {
    // The account was deleted, or never existed. Anything else may work later.
    if (error instanceof DidError && [404, 410].includes(error.status)) return null
    throw error
  }
}
