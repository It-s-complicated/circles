import 'server-only'

import { sql } from 'drizzle-orm'

import { circles, overrides, threads } from './db/schema.ts'

/**
 * Moderation in effect: for each subject and kind of action, the newest
 * override, unless it was an "un" one or has lapsed. It only counts when the
 * circle's owner wrote it, so join it with the circle's owner.
 */
export const activeOverrides = sql`(
  select subject, author_did, action, title from (
    select *, row_number() over (
      partition by subject, author_did, replace(action, 'un', '')
      order by created_at desc, uri desc
    ) as age
    from ${overrides}
  )
  where age = 1
    and action in ('hide', 'lock', 'pin', 'rename')
    and (until is null or until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)`

/** Whether an action is in effect on a thread of the query's `threads` and `circles` rows. */
export function threadHas(action: 'hide' | 'lock' | 'pin') {
  return sql<boolean>`exists (
    select 1 from ${activeOverrides} as o
    where o.subject = ${threads.uri} and o.author_did = ${circles.ownerDid} and o.action = ${action}
  )`.mapWith(Boolean)
}

/** The thread's title, or the one the circle's owner gave it. */
export const threadTitle = sql<string>`coalesce((
  select o.title from ${activeOverrides} as o
  where o.subject = ${threads.uri} and o.author_did = ${circles.ownerDid} and o.action = 'rename'
), ${threads.title})`
