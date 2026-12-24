import { assert, describe, it } from '@effect/vitest'
import { DateTime } from 'effect'
import { exactTime, timeAgo } from '#components/TimeAgo'

const reader = {
  now: Date.parse('2026-12-24T12:00:00Z'),
  locale: 'en-GB',
  timeZone: 'Europe/Berlin',
}
const at = (date: string) => DateTime.makeUnsafe(date)

describe('when something was written', () => {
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
  ])('%s is %s', (date, words) => {
    assert.strictEqual(timeAgo(at(date), reader), words)
  })

  it('follows the language and time zone of the reader', () => {
    const there = { ...reader, locale: 'de', timeZone: 'America/New_York' }
    assert.strictEqual(timeAgo(at('2026-12-24T09:00:00Z'), there), 'vor 3 Stunden')
    assert.match(exactTime(at('2026-12-24T09:00:00Z'), there), /24\. Dezember 2026.*04:00/)
  })
})
