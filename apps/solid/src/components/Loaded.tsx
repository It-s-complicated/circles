import type { Accessor, ParentProps } from 'solid-js'
import { createContext, createEffect, createMemo, createSignal, Show, useContext } from 'solid-js'
import { revalidate } from '@solidjs/router'

type Load<Args extends unknown[], T> = ((...args: Args) => Promise<T>) & {
  keyFor: (...args: Args) => string
}

// Each stale query registers for as long as it remains stale and mounted.
const OutdatedContext = createContext<() => () => void>()

export function OutdatedNote(props: ParentProps) {
  const [outdated, setOutdated] = createSignal(0)
  const mark = () => {
    setOutdated((count) => count + 1)
    return () => {
      setOutdated((count) => count - 1)
    }
  }
  return (
    <OutdatedContext value={mark}>
      {props.children}
      <Show when={outdated() > 0}>
        <div
          role="status"
          class="fixed inset-x-4 bottom-4 z-20 mx-auto flex w-fit items-center gap-3 card px-4 py-2 text-sm font-medium shadow-xl"
        >
          Couldn't refresh this page. It shows what was here before.
          <button type="button" class="button" onClick={() => revalidate()}>
            Try again
          </button>
        </div>
      </Show>
    </OutdatedContext>
  )
}

/**
 * Loads data for a page with one of the queries in circles.ts. When loading the
 * same thing again fails, what is there stays: not reaching the server says
 * nothing about who may read it. A refusal is an answer (null) and does replace
 * it, for good. Nothing is kept for another address or another page.
 */
export function createLoaded<Args extends [] | unknown[], T>(
  load: Load<Args, T>,
  args: () => Args,
): Accessor<T> {
  const markOutdated = useContext(OutdatedContext)
  const answer = createMemo<{ key: string; value: T; outdated: boolean }>((previous) => {
    const input = args()
    const key = load.keyFor(...input)
    return load(...input).then(
      (value) => ({ key, value, outdated: false }),
      (error: unknown) => {
        if (previous?.key !== key) throw error
        return { ...previous, outdated: true }
      },
    )
  })
  createEffect(
    () => answer().outdated,
    (outdated) => (outdated ? markOutdated() : undefined),
  )
  return () => answer().value
}
