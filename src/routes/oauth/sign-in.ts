import type { APIHandler } from 'filesystem-routing/api'

import { isSameOrigin, startSignIn, textField } from '@/server/auth/sign-in.ts'

export const POST: APIHandler = async ({ request }) => {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  const form = await request.formData()
  const handle = textField(form, 'handle').trim().replace(/^@/, '')
  return startSignIn(handle, textField(form, 'returnTo'))
}
