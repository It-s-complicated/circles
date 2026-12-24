import * as v from 'valibot'

import { LIMITS } from './limits.ts'

const line = (max: number, empty: string) =>
  v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty(empty),
    v.maxLength(max, `Keep it under ${max} characters`),
  )

// Record keys have at most 512 characters, and a private circle's one more in front.
const segment = v.pipe(v.string(), v.nonEmpty(), v.maxLength(513))

export const Sort = v.fallback(v.picklist(['new', 'top']), 'new')
export const CommentSort = v.fallback(v.picklist(['top', 'new', 'old']), 'top')
export const Page = v.fallback(
  v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIMITS.pages)),
  1,
)

export const CircleAddress = v.object({ owner: segment, key: segment })
export const ThreadAddress = v.object({
  ...CircleAddress.entries,
  author: segment,
  thread: segment,
})

export const NewCircle = v.object({
  name: line(LIMITS.name, 'Give the circle a name'),
  description: v.pipe(
    v.optional(v.string(), ''),
    v.trim(),
    v.maxLength(LIMITS.description, `Keep it under ${LIMITS.description} characters`),
  ),
  visibility: v.picklist(['public', 'private'], 'Choose who can see it'),
})

export const NewThread = v.object({
  title: line(LIMITS.title, 'Give the thread a title'),
  text: line(LIMITS.text, 'Write something to start it off'),
})

export const NewComment = v.object({ text: line(LIMITS.text, 'Write something first') })

export const Direction = v.picklist([1, 0, -1])

export const Member = v.object({ handle: line(253, 'Enter a handle') })
