import type { Html } from 'effect/ui/html'

/** A steady colour for a circle, from its key. */
const hue = (key: string) => {
  let hash = 7
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) % 360
  return hash
}

/**
 * The mark of a circle. An open ring anyone can walk into is a public circle, a
 * closed ring around its people is a private one.
 */
export const CircleMark = <M>(
  h: Html.H<M>,
  circle: { readonly key: string; readonly isPrivate: boolean },
  size: 'small' | 'large' = 'small',
) => {
  const stroke = `hsl(${hue(circle.key)} 55% 50%)`
  return h.svg
    .attrs({ viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none' })
    .class('shrink-0', size === 'small' ? 'size-5' : 'size-12')
    .children(
      h.circle.attrs({
        cx: '12',
        cy: '12',
        r: '9',
        stroke,
        'stroke-width': '4',
        'stroke-linecap': 'round',
        // The ring is 56.5 long. The gap points up and to the right.
        ...(!circle.isPrivate && {
          'stroke-dasharray': '43 13.5',
          transform: `rotate(${hue(circle.key) % 90} 12 12)`,
        }),
      }),
      circle.isPrivate && h.circle.attrs({ cx: '12', cy: '12', r: '2.5', fill: stroke }),
    )
}

const paths = {
  up: 'M12 19V5m-6 6 6-6 6 6',
  down: 'M12 5v14m6-6-6 6-6-6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  plus: 'M12 5v14M5 12h14',
} as const

export const Icon = <M>(h: Html.H<M>, name: keyof typeof paths) =>
  h.svg
    .attrs({
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.25',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
    .class('size-4 shrink-0')
    .children(h.path.attr('d', paths[name]))

/** The name of the app next to its mark: an open ring with someone stepping in. */
export const Wordmark = <M>(h: Html.H<M>) =>
  h.span.class('flex items-center gap-2 text-xl font-extrabold tracking-tight').children(
    h.svg
      .attrs({ viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none' })
      .class('size-7')
      .children(
        h.circle.attrs({
          cx: '12',
          cy: '12',
          r: '9',
          stroke: 'currentColor',
          'stroke-width': '4',
          'stroke-linecap': 'round',
          'stroke-dasharray': '43 13.5',
        }),
        h.circle.class('fill-accent').attrs({ cx: '18.5', cy: '5.5', r: '3.5' }),
      ),
    'Circles',
  )
