import 'server-only'

import type { DidString } from '@atproto/lex'
import type { SQL } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

import { circles, overrides, threads } from './db/schema.ts'

/**
 * Whether a moderation action by `ownerDid` is in effect on `subject`: the
 * newest override of that kind wins, unless it was an "un" one or has lapsed.
 */
export function hasOverride(
  action: 'hide' | 'lock' | 'pin',
  subject: SQL | SQLiteColumn,
  ownerDid: SQL | SQLiteColumn | DidString,
) {
  return sql<boolean>`coalesce((
    select o.action = ${action}
      and (o.until is null or o.until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    from ${overrides} as o
    where o.subject = ${subject}
      and o.author_did = ${ownerDid}
      and o.action in (${action}, ${`un${action}`})
    order by o.created_at desc, o.uri desc
    limit 1
  ), 0)`.mapWith(Boolean)
}

/** Whether an action is in effect on a thread of the query's `threads` and `circles` rows. */
export function threadHas(action: 'hide' | 'lock' | 'pin') {
  return hasOverride(action, threads.uri, circles.ownerDid)
}
