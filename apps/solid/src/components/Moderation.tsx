import { For } from 'solid-js'

import { isSameAddress } from '@/data/address.ts'
import type { ThreadAddress } from '@/data/address.ts'
import type { Moderation } from '@/data/input.ts'
import { moderate } from '@/data/circles.ts'

import { FormMessage, useFormIssues } from './Form.tsx'

const names: Record<Moderation, string> = {
  hide: 'Hide',
  unhide: 'Restore',
  lock: 'Lock',
  unlock: 'Unlock',
  pin: 'Pin',
  unpin: 'Unpin',
}

type ModerationProps = {
  thread: ThreadAddress
  /** The URI of a comment or the opening post, or null for the thread. */
  post: string | null
  /** What the buttons are about, for screen readers. */
  about: string
  actions: Moderation[]
}

/** What the circle's owner can do about a thread or comment. Every action can be taken back. */
export function ModerationButtons(props: ModerationProps) {
  const issues = useFormIssues(
    moderate,
    ([thread, post]) => post === props.post && isSameAddress(thread, props.thread),
  )
  return (
    <>
      <For each={props.actions} keyed={(action) => action}>
        {(action) => (
          <form method="post" action={moderate.with(props.thread, props.post, action())}>
            <button class="min-h-9 quiet-link px-1 text-sm">
              {names[action()]}
              <span class="sr-only"> {props.about}</span>
            </button>
          </form>
        )}
      </For>
      <FormMessage message={issues()['form']} />
    </>
  )
}
