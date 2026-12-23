import type { AtUriString, Client, LexMap, NsidString } from '@atproto/lex'
import type { SpaceClient } from '@atproto/lex-space'

export type RecordWrite =
  | { action: 'create' | 'update'; collection: NsidString; rkey: string; value: LexMap }
  | { action: 'delete'; collection: NsidString; rkey: string }

/**
 * One account's records in one circle: in the account's public repo for a
 * public circle, or in its repo inside the circle's space for a private one.
 * Code that writes records takes this, so it can't pick the wrong place.
 */
export type CircleRepo = {
  /** The at-uri a record has, or will have. */
  uri(collection: NsidString, rkey: string): AtUriString
  /** Applies the writes atomically. Returns the public repo's new revision; spaces have none to wait for. */
  write(writes: RecordWrite[]): Promise<{ rev: string | null }>
}

export function publicRepo(client: Client): CircleRepo {
  return {
    uri: (collection, rkey) => `at://${client.assertDid}/${collection}/${rkey}`,
    async write(writes) {
      const { body } = await client.applyWrites(() =>
        writes.map((write) => {
          const { collection, rkey } = write
          if (write.action === 'delete') {
            return { $type: 'com.atproto.repo.applyWrites#delete', collection, rkey }
          }
          const { action, value } = write
          return { $type: `com.atproto.repo.applyWrites#${action}`, collection, rkey, value }
        }),
      )
      return { rev: body.commit?.rev ?? null }
    },
  }
}

export function spaceRepo(space: SpaceClient): CircleRepo {
  return {
    uri: (collection, rkey) => `${space.uri}/${space.did}/${collection}/${rkey}`,
    async write(writes) {
      await space.applyWrites(() =>
        writes.map((write) => {
          const { collection, rkey } = write
          if (write.action === 'delete') {
            return { $type: 'com.atproto.space.applyWrites#delete', collection, rkey }
          }
          const { action, value } = write
          return { $type: `com.atproto.space.applyWrites#${action}`, collection, rkey, value }
        }),
      )
      return { rev: null }
    },
  }
}
