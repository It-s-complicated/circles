import { createEffect, createMemo, createSignal } from 'solid-js'

import type { Reader } from '@/data/time.ts'
import { exactTime, timeAgo } from '@/data/time.ts'

/**
 * When something was written, as its reader would say it. The exact time shows
 * on hover, on focus and with a tap.
 */
export function TimeAgo(props: { date: string }) {
  // The server can't know where its reader is, and the page has to start with
  // what the server rendered. An effect only runs in the browser, after that.
  const [reader, setReader] = createSignal<Reader>({
    now: Date.now(),
    locale: 'en-GB',
    timeZone: 'UTC',
  })
  const read = () => {
    const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions()
    setReader({ now: Date.now(), locale, timeZone })
  }
  createEffect(
    () => props.date,
    () => {
      read()
      const timer = setInterval(read, 60_000)
      return () => clearInterval(timer)
    },
  )
  const ago = createMemo(() => timeAgo(props.date, reader()))
  return (
    <time datetime={props.date} tabindex="0" class="time">
      {ago()}
      <span class="time-exact">{exactTime(props.date, reader())}</span>
    </time>
  )
}
