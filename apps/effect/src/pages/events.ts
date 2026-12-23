import { UiSchema } from 'effect/ui'

/** A page says when what its URL names isn't there, so the server can answer with 404. */
export const PageEvents = UiSchema.TaggedEnum({ Missed: {} })
