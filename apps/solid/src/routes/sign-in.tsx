import { createMemo, Show } from 'solid-js'
import { useLocation } from '@solidjs/router'
import { Title } from '@solidjs/meta'

import { Field, FormMessage, PageTitle } from '@/components/Form.tsx'

const ERRORS: Record<string, string> = {
  'sign-in': "That account's server could not be found. Check the handle, for example wren.test.",
  elsewhere:
    "Circles doesn't read that account's server, so nobody would see what you write. Use another account, or create one here.",
  'sign-up': "This app's server can't create accounts right now. Please try again later.",
  callback: 'The sign-in was cancelled or took too long. Please try again.',
}

export default function SignIn() {
  const location = useLocation()
  const error = createMemo(() => ERRORS[String(location.query['error'] ?? '')])
  const returnTo = () => String(location.query['returnTo'] ?? '/')
  return (
    <>
      <Title>Sign in · Circles</Title>
      <div class="mx-auto max-w-md space-y-5 pt-4">
        <PageTitle>Sign in</PageTitle>
        {/* Plain form posts: they lead to the account's own server, away from this page. */}
        <form method="post" action="/oauth/sign-in" class="space-y-5 card p-5 sm:p-6">
          <FormMessage message={error()} />
          <input type="hidden" name="returnTo" value={returnTo()} />
          <Field
            name="handle"
            label="Your handle"
            placeholder="wren.test"
            hint="You'll enter your password on your own server, never here."
            autocomplete="username"
            value={String(location.query['handle'] ?? '')}
            required
            issue={undefined}
          />
          <button class="button w-full button-primary">Continue</button>
        </form>
        <form method="post" action="/oauth/sign-up" class="space-y-3 card p-5 sm:p-6">
          <h2 class="text-lg">New here?</h2>
          <p class="text-sm text-pretty text-soft">
            Create an account on this app's server. It takes a minute and needs no invitation.
          </p>
          <input type="hidden" name="returnTo" value={returnTo()} />
          <button class="button w-full">Create account</button>
        </form>
        <Show when={import.meta.env.DEV}>
          <p class="text-center text-sm text-soft">
            In development, the footer signs you in as anyone.
          </p>
        </Show>
      </div>
    </>
  )
}
