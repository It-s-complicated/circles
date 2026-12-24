import { Clock, DateTime, Schema, Stream } from 'effect'
import { Subscription, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

/** What the words depend on besides the date. */
const Reader = Schema.Struct({
  now: Schema.Finite,
  locale: Schema.String,
  timeZone: Schema.String,
})
type Reader = typeof Reader.Type

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

/** How long ago for a week, then the day, with its year if that isn't this one. */
export const timeAgo = (date: DateTime.Utc, { locale, now, timeZone }: Reader): string => {
  const millis = date.epochMilliseconds
  const age = now - millis
  if (age < minute) return 'Just now'
  const ago = (length: number, unit: 'minute' | 'hour' | 'day') =>
    new Intl.RelativeTimeFormat(locale).format(-Math.floor(age / length), unit)
  if (age < hour) return ago(minute, 'minute')
  if (age < day) return ago(hour, 'hour')
  if (age < 7 * day) return ago(day, 'day')
  const year = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' })
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: 'numeric',
    month: 'short',
    ...(year.format(millis) !== year.format(now) && { year: 'numeric' }),
  }).format(millis)
}

export const exactTime = (date: DateTime.Utc, { locale, timeZone }: Reader): string =>
  new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'full', timeStyle: 'short' }).format(
    date.epochMilliseconds,
  )

const TimeAgoMessage = UiSchema.TaggedEnum({ Ticked: Reader.fields, Tapped: {} })

/**
 * When something was written, as its reader would say it. The exact time shows
 * on hover, on focus and with a tap.
 */
export const TimeAgo = Html.component({
  name: 'TimeAgo',
  props: Schema.Struct({ date: Schema.DateTimeUtc }),
  model: Reader,
  message: TimeAgoMessage,
}).make({
  // The server can't know where its reader is. The browser starts with what the
  // server rendered, and the first tick puts it right.
  init: () => ({
    now: DateTime.nowUnsafe().epochMilliseconds,
    locale: 'en-GB',
    timeZone: 'UTC',
  }),
  update: {
    Ticked: ($, { locale, now, timeZone }) => $.set({ locale, now, timeZone }),
    Tapped: ($) => $.model,
  },
  subscriptions: () => [
    Subscription.make(
      'clock',
      Stream.tick('1 minute').pipe(
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((now) => {
          const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions()
          return TimeAgoMessage.Ticked({ now, locale, timeZone })
        }),
      ),
    ),
  ],
  view: (h, reader) => {
    const { date } = h.props
    return (
      h.time
        .attrs({ datetime: DateTime.formatIso(date), tabindex: '0' })
        .class('time')
        // Inside a `summary` it must not fold the comment.
        .on('click', TimeAgoMessage.Tapped(), { preventDefault: true })
        .children(
          timeAgo(date, reader),
          h.span.class('time-exact').children(exactTime(date, reader)),
        )
    )
  },
})
