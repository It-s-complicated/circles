import type { Html } from 'effect/ui/html'

export const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`

/** Text as people typed it, with their line breaks. */
export const Prose = <M>(h: Html.H<M>, text: string) =>
  h.div.class('whitespace-pre-line wrap-anywhere').children(text)
