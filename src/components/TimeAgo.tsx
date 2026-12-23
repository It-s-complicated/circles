const UNITS = [
  ['year', 365 * 24 * 60],
  ['month', 30 * 24 * 60],
  ['week', 7 * 24 * 60],
  ['day', 24 * 60],
  ['hour', 60],
  ['minute', 1],
] as const

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

function ago(date: string): string {
  const minutes = (Date.now() - Date.parse(date)) / 60_000
  const unit = UNITS.find(([, length]) => minutes >= length)
  return unit ? relative.format(-Math.floor(minutes / unit[1]), unit[0]) : 'just now'
}

export function TimeAgo(props: { date: string }) {
  return (
    <time datetime={props.date} title={`${props.date.slice(0, 16).replace('T', ' ')} UTC`}>
      {ago(props.date)}
    </time>
  )
}
