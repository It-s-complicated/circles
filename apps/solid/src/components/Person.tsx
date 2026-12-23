import type { Person } from '@/server/people.ts'

/** Handles come from the network, and some no longer resolve. */
export const displayName = (person: Person) =>
  person.handle ? `@${person.handle}` : 'someone without a handle'

export function PersonName(props: { person: Person }) {
  return (
    <span class="font-medium wrap-anywhere" title={props.person.did}>
      {displayName(props.person)}
    </span>
  )
}
