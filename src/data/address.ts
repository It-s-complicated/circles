import type { Person } from '@/server/people.ts'

/** Which circle: its owner's handle or DID, and its key. */
export type CircleAddress = { owner: string; key: string }

/** Which thread in it: the author's handle or DID, and the thread's key. */
export type ThreadAddress = CircleAddress & { author: string; thread: string }

type CirclePlace = { owner: Person; key: string }
type ThreadPlace = { circle: CirclePlace; author: Person; key: string }

const nameOf = (person: Person) => person.handle ?? person.did

export function circlePath(circle: CirclePlace): string {
  return `/c/${nameOf(circle.owner)}/${circle.key}`
}

export function threadPath(thread: ThreadPlace): string {
  return `${circlePath(thread.circle)}/t/${nameOf(thread.author)}/${thread.key}`
}
