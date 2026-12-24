import * as fc from 'fast-check'

import type { App, Step } from './rules.ts'

/** Any one thing that someone does. */
export const step = fc.record<Step>({
  by: fc.constantFrom('owner', 'owner', 'first', 'second', 'outsider'),
  in: fc.constantFrom('solid', 'effect'),
  does: fc.constantFrom(
    ...(['let in', 'remove', 'thread', 'comment', 'comment', 'vote'] as const),
    ...(['hide', 'hide', 'lock', 'pin'] as const),
  ),
  whom: fc.constantFrom('first', 'second', 'outsider'),
  thread: fc.nat(9),
  comment: fc.nat(9),
  up: fc.boolean(),
  text: fc.constantFrom('', ' <b>&amp;"\'', ' 👩‍👩‍👧 שלום'),
})

/** One step in particular. */
export const does = (
  by: Step['by'],
  where: App,
  what: Step['does'],
  rest: Partial<Step> = {},
): Step => ({
  by,
  in: where,
  does: what,
  whom: 'first',
  thread: 0,
  comment: 0,
  up: true,
  text: '',
  ...rest,
})
