import 'server-only'

import type { AtUriString } from '@atproto/lex'

import type { CircleAddress, ThreadAddress } from '@/data/address.ts'
import * as garden from '@/lexicons/garden.ts'

import type { Access, ReadableCircle } from './access.ts'
import type { CommentSort } from './feeds.ts'
import { isSpaceUri } from './index/records.ts'
import { didFromUrl } from './people.ts'
import type { ThreadDetail } from './thread.ts'
import { readThread } from './thread.ts'

/** The circle at an address, or null if the viewer may not read it or it doesn't exist. */
export async function findCircle(
  access: Access,
  address: CircleAddress,
): Promise<ReadableCircle | null> {
  const owner = await didFromUrl(address.owner)
  return owner && access.circle(owner, address.key)
}

export type FoundThread = { circle: ReadableCircle; detail: ThreadDetail }

/** The thread at an address, in a circle that the viewer may read, or null. */
export async function findThread(
  access: Access,
  address: ThreadAddress,
  sort: CommentSort,
): Promise<FoundThread | null> {
  const circle = await findCircle(access, address)
  const author = circle && (await didFromUrl(address.author))
  if (!author) return null
  const record = `${author}/${garden.msg.thread.$type}/${address.thread}` as const
  const uri: AtUriString = isSpaceUri(circle.uri) ? `${circle.uri}/${record}` : `at://${record}`
  const detail = await readThread(access, circle, uri, sort)
  return detail && { circle, detail }
}
