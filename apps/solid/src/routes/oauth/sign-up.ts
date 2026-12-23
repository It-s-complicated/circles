import type { APIHandler } from 'filesystem-routing/api'

import { isSameOrigin, startSignUp, textField } from '@/server/auth/sign-in.ts'

export const POST: APIHandler = async ({ request }) => {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  return startSignUp(textField(await request.formData(), 'returnTo'))
}
