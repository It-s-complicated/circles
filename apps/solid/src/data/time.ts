/** What the words for a date depend on, besides the date. */
export type Reader = { now: number; locale: string; timeZone: string }

const MINUTE = 60_000
const UNITS = [
  { unit: 'minute', length: MINUTE, until: 60 * MINUTE },
  { unit: 'hour', length: 60 * MINUTE, until: 24 * 60 * MINUTE },
  { unit: 'day', length: 24 * 60 * MINUTE, until: 7 * 24 * 60 * MINUTE },
] as const

/** How long ago for a week, then the day, with its year if that isn't this one. */
export function timeAgo(date: string, { now, locale, timeZone }: Reader): string {
  const age = now - Date.parse(date)
  if (age < MINUTE) return 'Just now'
  const fitting = UNITS.find(({ until }) => age < until)
  if (fitting) {
    const { length, unit } = fitting
    return new Intl.RelativeTimeFormat(locale).format(-Math.floor(age / length), unit)
  }
  const yearOf = (time: number) =>
    new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' }).format(time)
  const isThisYear = yearOf(Date.parse(date)) === yearOf(now)
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(!isThisYear && { year: 'numeric' }),
  }).format(Date.parse(date))
}

export function exactTime(date: string, { locale, timeZone }: Reader): string {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'full',
    timeStyle: 'short',
  })
  return format.format(Date.parse(date))
}
