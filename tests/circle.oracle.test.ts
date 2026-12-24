import type { Observation } from '@tanstack/oracles'
import { differs, oracleProperty, pass, violation } from '@tanstack/oracles'
import * as fc from 'fast-check'
import { afterAll, beforeAll } from 'vitest'

import { openTable, play } from './play.mjs'
import type { App, History, Plan, SeenByAll, Step } from './rules.ts'
import { looksAfter, plan, predict } from './rules.ts'
import { startApps } from './support.mjs'

/*
 * One circle, used by several people through both apps in any order.
 *
 * 1. Only members read: a private circle is there for its owner and the people
 *    who are let in, and for nobody else, from the moment that changes.
 * 2. Same conversation: whoever may read a circle finds the same threads,
 *    comments, answers and votes in both apps, whichever app they came from.
 *    What a removed member wrote leaves with them. Being let in again doesn't
 *    bring it back, but writing something does.
 *
 *   hal posts in Effect        → tobias and hal see it in Solid
 *   tobias removes hal in Solid → hal can't open the circle in Effect,
 *                                and tobias doesn't see hal's post in either
 */

let apps: Awaited<ReturnType<typeof startApps>>
let table: Awaited<ReturnType<typeof openTable>>
beforeAll(async () => {
  apps = await startApps(2)
  table = await openTable(apps)
})
afterAll(() => apps?.stop())

const onlyMembersRead = 'only members read'
const sameConversation = 'same conversation'

const readers = (all: SeenByAll) =>
  Object.entries(all).flatMap(([who, circle]) => (circle === null ? [] : [who]))

const checkpoint = (index: number, app: App) => `${index} ${app}`

const step = fc.record<Step>({
  by: fc.constantFrom('owner', 'owner', 'first', 'second', 'outsider'),
  in: fc.constantFrom('solid', 'effect'),
  does: fc.constantFrom('let in', 'remove', 'thread', 'comment', 'comment', 'vote'),
  whom: fc.constantFrom('first', 'second', 'outsider'),
  thread: fc.nat(9),
  comment: fc.nat(9),
  up: fc.boolean(),
  text: fc.constantFrom('', ' <b>&amp;"\'', ' 👩‍👩‍👧 שלום'),
})
const history = fc.record<History>({
  isPrivate: fc.boolean(),
  members: fc.uniqueArray(fc.constantFrom('first', 'second'), { maxLength: 2 }),
  steps: fc.array(step, { minLength: 1, maxLength: 6 }),
})

const does = (by: Step['by'], where: App, what: Step['does'], rest: Partial<Step> = {}): Step => ({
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

/** Where the rules get interesting. Every run has to get here. */
const removedWriter = 'someone is removed after writing'
const silentReturn = 'someone is back and has written nothing yet'
const loudReturn = 'someone is back and writes again'
const forbiddenWrite = 'someone writes where they may not read'
const crossedAnswer = 'an answer in one app to a comment from the other'

function reached({ actions, isPrivate }: Plan): string[] {
  const states = new Set<string>()
  const members = new Set(['owner'])
  const written = new Set<string>()
  const gone = new Set<string>()
  const madeIn = new Map<string, App>()
  for (const action of actions) {
    const { by, does: what } = action
    if (what === 'let in' || what === 'remove') {
      if (by !== 'owner') continue
      const { whom } = action
      if (what === 'let in') {
        if (gone.has(whom) && !members.has(whom)) states.add(silentReturn)
        members.add(whom)
      } else {
        if (written.delete(whom)) {
          gone.add(whom)
          states.add(removedWriter)
        }
        members.delete(whom)
      }
    } else if (isPrivate && !members.has(by)) states.add(forbiddenWrite)
    else {
      if (gone.has(by)) states.add(loudReturn)
      written.add(by)
      if (what === 'vote') continue
      madeIn.set(action.name, action.in)
      if (what === 'comment' && action.to && madeIn.get(action.to) !== action.in) {
        states.add(crossedAnswer)
      }
    }
  }
  return [...states]
}

/** Changes what people saw, the last time that `change` finds something to change. */
function corrupt(
  trace: ReadonlyArray<Observation>,
  change: (seen: SeenByAll, before: SeenByAll | undefined) => SeenByAll | undefined,
): Observation[] | undefined {
  for (const [index, observation] of [...trace.entries()].toReversed()) {
    const before = trace[index - 2]?.value as SeenByAll | undefined
    const value = change(observation.value as SeenByAll, before)
    if (value) return trace.with(index, { ...observation, value })
  }
  return undefined
}

oracleProperty<History, Map<number, SeenByAll>, Plan>({
  id: 'one-circle-in-two-apps',
  law: {
    statement:
      'A private circle is there for its owner and its members only. Whoever may read a circle finds the same threads, comments, answers and votes in both apps. What a removed member wrote leaves with them, and is back once they have been let in again and written something.',
    authority:
      'docs/comparison.md, "Shared behavior" and the experiments "voluntary departure from a private Space" and "one network for both apps"',
    limits:
      'One PDS, and one action at a time. Not whether the directory lists a circle for someone who was just let in, how an answer to something that is gone is marked, or owner moderation. Solid takes votes from a script, so all votes here go through Effect.',
  },
  owns: [
    '../apps/solid/src/server/access.ts',
    '../apps/solid/src/server/thread.ts',
    '../apps/solid/src/server/write.ts',
    '../apps/solid/src/server/index/space.ts',
    '../apps/solid/src/server/index/public.ts',
    '../apps/effect/src/server/Access.ts',
    '../apps/effect/src/server/Circles.ts',
    '../apps/effect/src/server/Index.ts',
    '../apps/effect/src/server/SpaceSync.ts',
    '../apps/effect/src/server/PublicSync.ts',
  ],
  histories: {
    arbitrary: history,
    runs: 10,
    fixedSeeds: [1],
    bases: 1,
    states: [removedWriter, silentReturn, loudReturn, forbiddenWrite, crossedAnswer],
    constructed: [
      {
        name: 'a member is removed, comes back and writes',
        enters: [removedWriter, silentReturn, loudReturn],
        build: () => ({
          isPrivate: true,
          members: ['first'],
          steps: [
            does('first', 'effect', 'thread'),
            does('owner', 'solid', 'comment'),
            does('owner', 'effect', 'remove'),
            does('owner', 'solid', 'let in'),
            does('first', 'solid', 'thread'),
          ],
        }),
      },
      {
        name: 'the removed one tries again',
        enters: [removedWriter, forbiddenWrite],
        build: ({ steps }) => ({
          isPrivate: true,
          members: ['first'],
          steps: [
            does('owner', 'effect', 'thread'),
            does('first', 'solid', 'comment'),
            does('owner', 'solid', 'remove'),
            does('first', steps[0]!.in, 'comment'),
            does('first', steps[0]!.in, 'let in'),
          ],
        }),
      },
      {
        name: 'a conversation goes back and forth',
        enters: [crossedAnswer],
        build: ({ isPrivate, steps }) => ({
          isPrivate,
          members: ['first'],
          steps: [
            does('owner', 'solid', 'thread', { text: steps[0]!.text }),
            does('first', 'effect', 'comment'),
            does('owner', 'solid', 'comment', { comment: 1 }),
            does('first', 'effect', 'comment', { comment: 2 }),
            does('owner', 'effect', 'vote', { comment: 2, up: steps[0]!.up }),
            does('first', 'effect', 'vote', { up: false }),
          ],
        }),
      },
    ],
  },
  resolve: plan,
  model: predict,
  reached,
  async driver(actions, observe) {
    await play(table, actions, (index, app, seen) => observe(checkpoint(index, app), seen))
  },
  check(todo, trace, expected) {
    const seen = new Map(trace.map((observation) => [observation.checkpoint, observation.value]))
    for (const index of looksAfter(todo)) {
      for (const app of ['solid', 'effect'] as const) {
        const at = checkpoint(index, app)
        const actual = seen.get(at) as SeenByAll | undefined
        if (!actual) return violation(at, 'nobody looked', sameConversation)
        const owed = expected.get(index)!
        const wrong =
          differs(
            at,
            onlyMembersRead,
            readers(actual),
            readers(owed),
            'other people can read it',
          ) ?? differs(at, sameConversation, actual, owed, 'someone sees something else')
        if (wrong) return wrong
      }
    }
    return pass
  },
  calibrations: [
    {
      name: 'a removed member still gets the page from before',
      law: onlyMembersRead,
      history: { constructed: 'the removed one tries again' },
      corrupt: (trace) =>
        corrupt(trace, (seen, before) =>
          before?.first && !seen.first ? { ...seen, first: before.first } : undefined,
        ),
    },
    {
      name: 'the owner still sees what a removed member wrote',
      law: sameConversation,
      history: { constructed: 'the removed one tries again' },
      corrupt: (trace) =>
        corrupt(trace, (seen, before) =>
          before?.first && !seen.first ? { ...seen, owner: before.owner } : undefined,
        ),
    },
    {
      name: 'an answer is shown next to what it answers',
      law: sameConversation,
      history: { constructed: 'a conversation goes back and forth' },
      corrupt: (trace) =>
        corrupt(trace, (seen) => {
          const owner = structuredClone(seen.owner)
          const answer = Object.values(owner ?? {})
            .flatMap(({ comments }) => Object.values(comments))
            .find(({ parent }) => parent !== null)
          if (!answer) return undefined
          answer.parent = null
          return { ...seen, owner }
        }),
    },
  ],
  timeout: 60_000,
})
