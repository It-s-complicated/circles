import type { ParentProps } from 'solid-js'
import { Show } from 'solid-js'
import { useLocation } from '@solidjs/router'

import { signInPath } from '@/data/address.ts'
import { getViewer } from '@/data/circles.ts'

import { createLoaded } from './Loaded.tsx'
import { Notice } from './Notice.tsx'

/** Shows its children to people who are signed in, and everyone else the way there. */
export function SignInFirst(props: ParentProps<{ to: string }>) {
  const viewer = createLoaded(getViewer, () => [])
  const location = useLocation()
  return (
    <Show
      when={viewer()}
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
