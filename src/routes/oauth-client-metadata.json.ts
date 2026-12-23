import type { APIHandler } from 'filesystem-routing/api'

import { clientMetadata } from '@/server/auth/oauth.ts'

/** Tells a PDS who is asking. Loopback clients (`pnpm dev`) don't need it. */
export const GET: APIHandler = () => Response.json(clientMetadata)
