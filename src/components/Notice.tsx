import type { ParentProps } from 'solid-js'
import { createEffect } from 'solid-js'
import { getRequestEvent, isServer } from '@solidjs/web'
import { Title } from '@solidjs/meta'

/** An empty state: what is missing here, and what to do about it. */
export function Notice(props: ParentProps<{ title: string }>) {
  return (
    <section class="flex flex-col items-center gap-3 card px-6 py-12 text-center">
      <svg viewBox="0 0 48 48" class="size-12 text-line" fill="none" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r="19"
          stroke="currentColor"
          stroke-width="5"
          stroke-dasharray="4 8"
          stroke-linecap="round"
        />
      </svg>
      <h2 class="text-xl">{props.title}</h2>
      <div class="max-w-md space-y-4 text-pretty text-soft">{props.children}</div>
    </section>
  )
}

/** The same page for something that never existed and something the viewer may not know about. */
export function NotFound() {
  if (isServer) {
    const event = getRequestEvent()
    if (event) event.response.status = 404
  }
  return (
    <>
      <Title>Not found · Circles</Title>
      <Notice title="Nothing here for you">
        <p>
          This page doesn't exist, or it is only visible to certain people. If someone sent you the
          link, check that you are signed in with the right account.
        </p>
        <a class="button" href="/">
          Go home
        </a>
      </Notice>
    </>
  )
}

export function Trouble(props: { error: unknown; retry: () => void }) {
  createEffect(
    () => props.error,
    (error) => console.error(error),
  )
  return (
    <div role="alert">
      <Notice title="That didn't work">
        <p>Something went wrong on our side. Trying again often helps.</p>
        <button type="button" class="button" onClick={() => props.retry()}>
          Try again
        </button>
      </Notice>
    </div>
  )
}
