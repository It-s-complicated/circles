import type { Accessor, ParentProps } from 'solid-js'
import { createContext, createMemo, createSignal, onCleanup, Show, useContext } from 'solid-js'
import { revalidate } from '@solidjs/router'
import { isServer } from '@solidjs/web'

type Load<Args extends unknown[], T> = ((...args: Args) => Promise<T>) & {
  keyFor: (...args: Args) => string
}

type MarkOutdated = (id: symbol, isOutdated: boolean) => void

const OutdatedContext = createContext<MarkOutdated>()

/** Says so when something inside is older than the last attempt to load it. */
export function OutdatedNote(props: ParentProps) {
  // Written when a page goes away, too.
  const [outdated, setOutdated] = createSignal<ReadonlySet<symbol>>(new Set(), {
    ownedWrite: true,
  })
  const mark: MarkOutdated = (id, isOutdated) => {
    // On the server everything is loaded for the first time.
    if (isServer) return
    setOutdated((ids) => {
      if (ids.has(id) === isOutdated) return ids
      return new Set(isOutdated ? [...ids, id] : [...ids].filter((other) => other !== id))
    })
  }
  return (
    <OutdatedContext value={mark}>
      {props.children}
      <Show when={outdated().size > 0}>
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
  const id = Symbol('loaded')
  let last: { key: string; value: T } | undefined
  let latest: Promise<T> | undefined
  onCleanup(() => {
    // What is still loading has nobody to tell any more.
    latest = undefined
    markOutdated(id, false)
  })

  return createMemo(() => {
    const key = load.keyFor(...args())
    const loading = load(...args())
    // The server loads everything once, so it has nothing older to show. Solid also sees from
    // the router's own promise when it started, and doesn't take it for a request that had to wait.
    if (isServer) return loading
    latest = loading
    return loading.then(
      (value) => {
        // An older request must not undo what a newer one found out.
        if (latest === loading) {
          last = { key, value }
          markOutdated(id, false)
        }
        return value
      },
      (error: unknown) => {
        if (last?.key !== key) throw error
        if (latest === loading) markOutdated(id, true)
        return last.value
      },
    )
  })
}
