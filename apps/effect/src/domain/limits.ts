/**
 * How long things may get when people write them here. `characters` are what a
 * reader would count, so an emoji is one. `bytes` is what the lexicon allows,
 * which only matters for text that piles marks onto letters. Reading is more
 * generous: every record that matches its lexicon is shown in full.
 */
export const limits = {
  name: { characters: 80, bytes: 5_000 },
  description: { characters: 500, bytes: 30_000 },
  title: { characters: 200, bytes: 5_000 },
  post: { characters: 40_000, bytes: 1_000_000 },
  comment: { characters: 10_000, bytes: 1_000_000 },
} as const
export type Limit = (typeof limits)[keyof typeof limits]

const segmenter = new Intl.Segmenter()
const encoder = new TextEncoder()

const countCharacters = (text: string): number => {
  let count = 0
  for (const _ of segmenter.segment(text)) count++
  return count
}

export const isShort = (text: string, { characters }: Limit): boolean =>
  text.length <= characters || countCharacters(text) <= characters

export const isSmall = (text: string, { bytes }: Limit): boolean =>
  encoder.encode(text).length <= bytes

/** How many characters are left, once there are few. Below zero, there are too many. */
export const charactersLeft = (text: string, { characters }: Limit): number | null => {
  const few = Math.max(20, characters / 10)
  // No text has more characters than units. Counting a long one takes a while.
  if (text.length < characters - few) return null
  const left = characters - countCharacters(text.trim())
  return left <= few ? left : null
}
