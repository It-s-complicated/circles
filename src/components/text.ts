import { DateTime } from 'effect'
import type { Html } from 'effect/ui/html'

/** The server and the browser have to print the same text, so dates are in UTC. */
const day = (date: DateTime.Utc) =>
  DateTime.formatUtc(date, { locale: 'en-GB', day: 'numeric', month: 'short', year: 'numeric' })
const minute = (date: DateTime.Utc) =>
  DateTime.formatUtc(date, { locale: 'en-GB', dateStyle: 'long', timeStyle: 'short' })

export const Time = <M>(h: Html.H<M>, date: DateTime.Utc) =>
  h.time
    .attrs({ datetime: DateTime.formatIso(date), title: `${minute(date)} UTC` })
    .children(day(date))

export const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`

/** Text as people typed it, with their line breaks. */
export const Prose = <M>(h: Html.H<M>, text: string) =>
  h.div.class('whitespace-pre-line wrap-anywhere').children(text)
