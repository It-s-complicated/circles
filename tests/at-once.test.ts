import * as fc from 'fast-check'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { openTable, play } from './play.mjs'
import type { App, History, SeenByAll, Step } from './rules.ts'
import { plan, predictAnyOrder } from './rules.ts'
import { does, step } from './steps.ts'
import { startApps } from './support.mjs'

/*
 * What people do at the same moment ends as if they had waited for each other,
 * in some order, and both apps agree on which.
 *
 *   hal answers in Effect while tobias locks the thread in Solid
 *     → the answer is there in both apps, or in neither
 *
 * Who is first is luck, so the same history can end in several ways. That's why
 * this isn't part of circle.oracle.test.ts, which plays a history twice to compare.
 */

let apps: Awaited<ReturnType<typeof startApps>>
let table: Awaited<ReturnType<typeof openTable>>
beforeAll(async () => {
  apps = await startApps(4)
  table = await openTable(apps)
})
afterAll(() => apps?.stop())

async function endsAsInSomeOrder(history: History, atOnce: number[]) {
  const todo = plan(history, atOnce)
  const seen: Partial<Record<App, SeenByAll>> = {}
  await play(table, todo, (_index, app, all) => {
    seen[app] = all
  })
  expect(predictAnyOrder(todo)).toContainEqual(seen.solid)
  expect(seen.effect).toEqual(seen.solid)
}

/** Few enough milliseconds that nobody is done before the last one begins. */
const start = fc.nat(40)
/** The same thing again can end well, so there is no smaller failure to look for. */
const endOnFailure = true
const app = fc.constantFrom<App>('solid', 'effect')

const answer = (by: Step['by'], where: App) => does(by, where, 'comment', { comment: 1 })

/** What happens at once in a private thread with one comment, in any of the apps. */
const moments: Record<string, (one: App, two: App, three: App) => Step[]> = {
  'three people answer': (one, two, three) => [
    answer('owner', one),
    answer('first', two),
    answer('second', three),
  ],
  'someone is removed while they answer': (one, two, three) => [
    does('owner', one, 'remove'),
    answer('first', two),
    answer('second', three),
  ],
  'someone is let in while they answer': (one, two, three) => [
    does('owner', one, 'let in', { whom: 'outsider' }),
    answer('outsider', two),
    answer('second', three),
  ],
  'a thread is locked while people answer': (one, two, three) => [
    does('owner', one, 'lock'),
    answer('first', two),
    answer('second', three),
  ],
  'a comment is hidden while people answer it': (one, two, three) => [
    does('owner', one, 'hide', { comment: 1 }),
    answer('first', two),
    answer('second', three),
  ],
}

test.each(Object.entries(moments))('%s', async (_name, moment) => {
  await fc.assert(
    fc.asyncProperty(app, app, app, fc.tuple(start, start, start), async (...given) => {
      const [one, two, three, atOnce] = given
      const steps = [
        does('first', 'effect', 'thread'),
        does('second', 'solid', 'comment'),
        ...moment(one, two, three),
      ]
      const members: History['members'] = ['first', 'second']
      await endsAsInSomeOrder({ isPrivate: true, members, steps }, atOnce)
    }),
    { numRuns: 5, endOnFailure },
  )
})

test('any three things', async () => {
  const history = fc.record<History>({
    isPrivate: fc.boolean(),
    members: fc.constant(['first', 'second']),
    steps: fc.array(step, { minLength: 3, maxLength: 6 }),
  })
  const atOnce = fc.tuple(start, start, start)
  await fc.assert(fc.asyncProperty(history, atOnce, endsAsInSomeOrder), {
    numRuns: 6,
    endOnFailure,
  })
})
