import { action, createOptimistic, createSignal, Show } from 'solid-js'
import { revalidate, useLocation, useNavigate } from '@solidjs/router'
import ArrowBigDown from '@lucide/solid/icons/arrow-big-down'
import ArrowBigUp from '@lucide/solid/icons/arrow-big-up'

import { getViewer } from '@/data/circles.ts'
import { submitVote } from '@/data/api.ts'
import { signInPath } from '@/data/address.ts'
import type { ThreadAddress } from '@/data/address.ts'

import { createLoaded } from './Loaded.tsx'

type VotesProps = {
  thread: ThreadAddress
  /** The comment's URI, or null to vote on the thread. */
  comment: string | null
  score: number
  /** The viewer's own vote: 1, -1 or 0. */
  vote: number
}

export function Votes(props: VotesProps) {
  const viewer = createLoaded(getViewer, () => [])
  const navigate = useNavigate()
  const location = useLocation()
  const [vote, setVote] = createOptimistic(() => props.vote)
  const [failed, setFailed] = createSignal(false)

  const cast = action(function* (direction: number) {
    setVote(direction)
    yield submitVote(props.thread, props.comment, direction)
  })

  const press = async (direction: number) => {
    if (!viewer()) {
      navigate(signInPath(location.pathname))
      return
    }
    setFailed(false)
    try {
      await cast(vote() === direction ? 0 : direction)
    } catch {
      setFailed(true)
      // It may have been refused because the page is out of date.
      revalidate()
    }
  }

  return (
    <div class="flex items-center gap-1" role="group" aria-label="Votes">
      <button
        type="button"
        class="grid size-9 place-items-center rounded-full text-soft hover:bg-tint hover:text-accent aria-pressed:bg-tint aria-pressed:text-accent"
        aria-label="Vote up"
        aria-pressed={vote() === 1 ? 'true' : 'false'}
        onClick={() => void press(1)}
      >
        <ArrowBigUp class={vote() === 1 ? 'size-5 fill-current' : 'size-5'} aria-hidden="true" />
      </button>
      <output class="min-w-5 text-center text-sm font-semibold tabular-nums" aria-label="Score">
        {props.score - props.vote + vote()}
      </output>
      <button
        type="button"
        class="grid size-9 place-items-center rounded-full text-soft hover:bg-private-tint hover:text-private aria-pressed:bg-private-tint aria-pressed:text-private"
        aria-label="Vote down"
        aria-pressed={vote() === -1 ? 'true' : 'false'}
        onClick={() => void press(-1)}
      >
        <ArrowBigDown class={vote() === -1 ? 'size-5 fill-current' : 'size-5'} aria-hidden="true" />
      </button>
      <Show when={failed()}>
        <span role="alert" class="text-sm text-danger">
          Your vote wasn't saved
        </span>
      </Show>
    </div>
  )
}
