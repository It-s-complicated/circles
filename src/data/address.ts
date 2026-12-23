import type { Person } from '@/server/people.ts'

/**
 * Marks the key of a private circle in an address. An owner can have a public
 * and a private circle with the same key, and what someone writes in the
 * private one must never end up in the other. No record key contains a `!`.
 */
export const PRIVATE_KEY_PREFIX = '!'

/** Which circle: its owner's handle or DID, and its key as `addressKey` gives it. */
export type CircleAddress = { owner: string; key: string }

/** Which thread in it: the author's handle or DID, and the thread's key. */
export type ThreadAddress = CircleAddress & { author: string; thread: string }

type CirclePlace = { owner: Person; key: string; private: boolean }
type ThreadPlace = { circle: CirclePlace; author: Person; key: string }

/** An address as one text. The router sorts the fields of what a form was sent with, so their order means nothing. */
export function addressId(address: CircleAddress | ThreadAddress): string {
  const { owner, key, author, thread }: CircleAddress & Partial<ThreadAddress> = address
  return [owner, key, author, thread].join('/')
}

/** Whether a submission is about this address. It has none if it was too long to repeat after a page load. */
export function isSameAddress<Address extends CircleAddress>(
  submitted: Address | undefined,
  address: Address,
): boolean {
  return submitted !== undefined && addressId(submitted) === addressId(address)
}

export function addressKey(circle: { key: string; private: boolean }): string {
  return circle.private ? `${PRIVATE_KEY_PREFIX}${circle.key}` : circle.key
}

const nameOf = (person: Person) => person.handle ?? person.did

export function circlePath(circle: CirclePlace): string {
  return `/c/${nameOf(circle.owner)}/${addressKey(circle)}`
}

export function threadPath(thread: ThreadPlace): string {
  return `${circlePath(thread.circle)}/t/${nameOf(thread.author)}/${thread.key}`
}

/** The sign-in page, and where to go from there. */
export function signInPath(returnTo: string): string {
  return `/sign-in?${new URLSearchParams({ returnTo })}`
}
