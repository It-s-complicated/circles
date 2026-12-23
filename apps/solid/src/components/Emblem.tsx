const HUES = [232, 262, 200, 168, 330, 24, 290, 142]

/**
 * A circle's ring: open for a public circle, closed for a private one. Its
 * color and the position of the opening come from the circle's key.
 */
export function Emblem(props: { circleKey: string; private: boolean; class?: string }) {
  const seed = () => {
    let sum = 7
    for (const char of props.circleKey) sum = (sum * 31 + (char.codePointAt(0) ?? 0)) % 9973
    return sum
  }
  return (
    <svg
      viewBox="0 0 48 48"
      class={['shrink-0', props.class ?? 'size-10']}
      style={{ '--hue': String(HUES[seed() % HUES.length]) }}
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="24"
        cy="24"
        r="17"
        stroke="light-dark(oklch(0.55 0.19 var(--hue)), oklch(0.78 0.13 var(--hue)))"
        stroke-width="8"
        stroke-linecap="round"
        pathLength="100"
        stroke-dasharray={props.private ? undefined : '78 22'}
        transform={`rotate(${seed() % 360} 24 24)`}
      />
      {props.private && (
        <circle
          cx="24"
          cy="24"
          r="4.5"
          fill="light-dark(oklch(0.55 0.19 var(--hue)), oklch(0.78 0.13 var(--hue)))"
        />
      )}
    </svg>
  )
}
