import 'server-only'

import { createDidResolver } from '@atproto-labs/did-resolver'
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
