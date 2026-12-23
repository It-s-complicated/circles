import type { APIHandler } from 'filesystem-routing/api'

import { isSameOrigin, signOut } from '@/server/auth/sign-in.ts'

export const POST: APIHandler = ({ request }) =>
  isSameOrigin(request) ? signOut(request) : new Response(null, { status: 403 })
