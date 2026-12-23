import 'server-only'

import type { OAuthClientMetadataInput } from '@atproto/oauth-client-node'
import {
  buildAtprotoLoopbackClientMetadata,
  NodeOAuthClient,
  requestLocalLock,
} from '@atproto/oauth-client-node'
import { eq, lt } from 'drizzle-orm'
import { env } from 'virtual:solid-env/server'

import * as de from '@/lexicons/de.ts'

import { db } from '../db/client.ts'
import { oauthSessions, oauthStates } from '../db/schema.ts'
import { INDEXED_COLLECTIONS } from '../index/records.ts'
import { safeFetch } from '../network.ts'

const SIGN_IN_TIMEOUT = 60 * 60 * 1000

type LoopbackOrigin = `http://127.0.0.1:${number}`

const appOrigin = env.APP_ORIGIN
const isLoopback = (origin: string): origin is LoopbackOrigin =>
  origin.startsWith('http://127.0.0.1:')
const isHttps = (origin: string): origin is `https://${string}` => origin.startsWith('https://')

// Collections are listed in full. A bare `space:` scope stands for the ones the
// space type declares, which the PDS would have to look up, and that lexicon
// is never published.
const collections = INDEXED_COLLECTIONS.map((nsid) => `collection=${nsid}`).join('&')
const spaceType = de.einzelmensch.circles.circle.main.$spaceType

const scope = [
  'atproto',
  `repo?${collections}`,
  `space:${spaceType}?authority=*&${collections}`,
  // Creating private circles, and managing the members of one's own.
  `space:${spaceType}?action=read_self&manage=create&manage=update&${collections}`,
].join(' ')

export const clientMetadata = describeClient()

function describeClient(): OAuthClientMetadataInput {
  if (isLoopback(appOrigin)) {
    return buildAtprotoLoopbackClientMetadata({
      scope,
      redirect_uris: [`${appOrigin}/oauth/callback`],
    })
  }
  if (!isHttps(appOrigin)) throw new Error('APP_ORIGIN must be https, or http://127.0.0.1:<port>')
  return {
    client_id: `${appOrigin}/oauth-client-metadata.json`,
    client_name: 'Circles',
    client_uri: appOrigin,
    redirect_uris: [`${appOrigin}/oauth/callback`],
    scope,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    application_type: 'web',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  }
}

export const oauthClient = new NodeOAuthClient({
  clientMetadata,
  allowHttp: env.LOCAL_NETWORK,
  handleResolver: env.PDS_URL,
  plcDirectoryUrl: env.PLC_URL,
  safeFetch,
  requestLock: requestLocalLock,
  stateStore: {
    get(key) {
      const row = db.select().from(oauthStates).where(eq(oauthStates.key, key)).get()
      return row && JSON.parse(row.value)
    },
    set(key, state) {
      db.delete(oauthStates)
        .where(lt(oauthStates.createdAt, Date.now() - SIGN_IN_TIMEOUT))
        .run()
      db.insert(oauthStates)
        .values({ key, value: JSON.stringify(state), createdAt: Date.now() })
        .run()
    },
    del(key) {
      db.delete(oauthStates).where(eq(oauthStates.key, key)).run()
    },
  },
  sessionStore: {
    get(did) {
      const row = db.select().from(oauthSessions).where(eq(oauthSessions.did, did)).get()
      return row && JSON.parse(row.value)
    },
    set(did, session) {
      const value = JSON.stringify(session)
      db.insert(oauthSessions)
        .values({ did, value })
        .onConflictDoUpdate({ target: oauthSessions.did, set: { value } })
        .run()
    },
    del(did) {
      db.delete(oauthSessions).where(eq(oauthSessions.did, did)).run()
    },
  },
})
