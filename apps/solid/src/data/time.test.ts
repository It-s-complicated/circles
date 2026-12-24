import { expect, it } from 'vite-plus/test'

import { exactTime, timeAgo } from './time.ts'

const reader = {
  now: Date.parse('2026-12-24T12:00:00Z'),
  locale: 'en-GB',
  timeZone: 'Europe/Berlin',
}

it.each([
  ['2026-12-24T12:00:30Z', 'Just now'],
  ['2026-12-24T11:59:01Z', 'Just now'],
  ['2026-12-24T11:59:00Z', '1 minute ago'],
  ['2026-12-24T11:00:01Z', '59 minutes ago'],
  ['2026-12-24T11:00:00Z', '1 hour ago'],
  ['2026-12-23T12:00:01Z', '23 hours ago'],
  ['2026-12-23T12:00:00Z', '1 day ago'],
  ['2026-12-17T12:00:01Z', '6 days ago'],
  ['2026-12-17T12:00:00Z', '17 Dec'],
  // Already the new year in Berlin.
  ['2025-12-31T23:30:00Z', '1 Jan'],
  ['2025-12-31T22:30:00Z', '31 Dec 2025'],
])('says %s as %s', (date, words) => {
  expect(timeAgo(date, reader)).toBe(words)
})

it('follows the language and time zone of the reader', () => {
  const there = { ...reader, locale: 'de', timeZone: 'America/New_York' }
  expect(timeAgo('2026-12-24T09:00:00Z', there)).toBe('vor 3 Stunden')
  expect(exactTime('2026-12-24T09:00:00Z', there)).toMatch(/24\. Dezember 2026.*04:00/)
})
