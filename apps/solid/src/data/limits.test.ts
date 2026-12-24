import * as v from 'valibot'
import { expect, it } from 'vite-plus/test'

import * as input from './input.ts'
import { charactersLeft, LIMITS } from './limits.ts'

/** One character to a reader, eight units to JavaScript and 18 bytes. */
const family = '👩‍👩‍👧'

it('only mentions how many characters are left once there are few', () => {
  expect(charactersLeft('', LIMITS.name)).toBeNull()
  expect(charactersLeft('a'.repeat(59), LIMITS.name)).toBeNull()
  expect(charactersLeft('a'.repeat(60), LIMITS.name)).toBe(20)
  expect(charactersLeft('a'.repeat(83), LIMITS.name)).toBe(-3)
  expect(charactersLeft('a'.repeat(35_999), LIMITS.post)).toBeNull()
  expect(charactersLeft('a'.repeat(36_000), LIMITS.post)).toBe(4_000)
})

it('counts what a reader counts, and no space around it', () => {
  expect(charactersLeft(family.repeat(59), LIMITS.name)).toBeNull()
  expect(charactersLeft(`  ${family.repeat(79)}  `, LIMITS.name)).toBe(1)
})

it.each([
  ['a circle name', input.NewCircle.entries.name, 80],
  ['a description', input.NewCircle.entries.description, 500],
  ['a thread title', input.NewThread.entries.title, 200],
  ['an opening post', input.NewThread.entries.text, 40_000],
  ['a comment', input.NewComment.entries.text, 10_000],
])('takes %s of up to %3$s characters', (_, schema, most) => {
  const issue = `Use at most ${most.toLocaleString('en')} characters`
  expect(v.is(schema, family.repeat(most))).toBe(true)
  const tooLong = v.safeParse(schema, family.repeat(most + 1))
  expect(tooLong.issues?.[0].message).toBe(issue)
})

it('refuses few characters that would take more bytes than a record may have', () => {
  const { issues } = v.safeParse(input.NewCircle.entries.name, `a${'\u0301'.repeat(2_500)}`)
  expect(issues?.map(({ message }) => message)).toEqual([
    'This takes up too much space. Use fewer combined accents or emoji',
  ])
})
