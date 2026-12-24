import * as v from 'valibot'

import type { Limit } from './limits.ts'
import { LIMITS, MAX_PAGES } from './limits.ts'

const upTo = ({ bytes, characters }: Limit) => {
  return v.pipe(
    v.string(),
    v.trim(),
    v.maxGraphemes(characters, `Use at most ${characters.toLocaleString('en')} characters`),
    v.maxBytes(bytes, 'This takes up too much space. Use fewer combined accents or emoji'),
  )
}
const text = (limit: Limit, empty: string) => v.pipe(upTo(limit), v.nonEmpty(empty))

// Record keys have at most 512 characters, and a private circle's one more in front.
const segment = v.pipe(v.string(), v.nonEmpty(), v.maxLength(513))

export const Sort = v.fallback(v.picklist(['new', 'top']), 'new')
export const CommentSort = v.fallback(v.picklist(['top', 'new', 'old']), 'top')
export const Page = v.fallback(
  v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_PAGES)),
  1,
)

export const CircleAddress = v.object({ owner: segment, key: segment })
export const ThreadAddress = v.object({
  ...CircleAddress.entries,
  author: segment,
  thread: segment,
})

export const NewCircle = v.object({
  name: text(LIMITS.name, 'Give the circle a name'),
  description: v.optional(upTo(LIMITS.description), ''),
  visibility: v.picklist(['public', 'private'], 'Choose who can see it'),
})

export const NewThread = v.object({
  title: text(LIMITS.title, 'Give the thread a title'),
  text: text(LIMITS.post, 'Write something to start it off'),
})

export const NewComment = v.object({ text: text(LIMITS.comment, 'Write something first') })

export const Direction = v.picklist([1, 0, -1])

/** What a circle's owner can do about a thread, and the first two about a comment. */
export const Moderation = v.picklist(['hide', 'unhide', 'lock', 'unlock', 'pin', 'unpin'])
export type Moderation = v.InferOutput<typeof Moderation>

export const Member = v.object({
  handle: v.pipe(v.string(), v.trim(), v.nonEmpty('Enter a handle'), v.maxLength(253)),
})
