import type { ParentProps } from 'solid-js'
import { Show } from 'solid-js'
import { useLocation } from '@solidjs/router'

import { signInPath } from '@/data/address.ts'

import { useSignedIn } from './AppShell.tsx'
import { Notice } from './Notice.tsx'

/** Shows its children to people who are signed in, and everyone else the way there. */
export function SignInFirst(props: ParentProps<{ to: string }>) {
  const signedIn = useSignedIn()
  const location = useLocation()
  return (
    <Show
      when={signedIn()}
      fallback={
        <Notice title={`Sign in to ${props.to}`}>
          <a class="button button-primary" href={signInPath(location.pathname)}>
            Sign in or create an account
          </a>
        </Notice>
      }
    >
      {props.children}
    </Show>
  )
}
