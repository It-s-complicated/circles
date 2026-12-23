import type { APIHandler } from 'filesystem-routing/api'

import { isSameOrigin, signedIn, textField } from '@/server/auth/sign-in.ts'

/** Switches between seeded accounts in development. Production builds only contain the 404. */
export const POST: APIHandler = async ({ request }) => {
  if (import.meta.env.DEV && isSameOrigin(request)) {
    const { isSeedUser, devAgent, signInAsSeedUser } = await import('@/server/auth/dev.ts')
    const form = await request.formData()
    const user = form.get('user')
    if (isSeedUser(user)) {
      const agent = await devAgent(await signInAsSeedUser(user))
      return signedIn(request, agent, 'dev', textField(form, 'returnTo'))
    }
  }
  return new Response(null, { status: 404 })
}
