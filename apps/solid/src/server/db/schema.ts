import type { AtUriString, DidString } from '@atproto/lex'
import type { SpaceRefString } from '@atproto/lex-space'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// The index. Everything here is copied from people's repos and can be rebuilt.
// Private rows have `at:space/…` URIs, public ones `at://…`, and records.ts
// makes sure that neither ever points at the other.

export const circles = sqliteTable(
  'circles',
  {
    /** Public: the group record's at-uri. Private: the space's URI. */
    uri: text().$type<AtUriString | SpaceRefString>().primaryKey(),
    /** What `thread.group` and `subscription.group` point at. */
    groupUri: text('group_uri').$type<AtUriString>().notNull(),
    ownerDid: text('owner_did').$type<DidString>().notNull(),
    /** The group's record key, or the space key. With the owner, it makes the circle's URL. */
    key: text().notNull(),
    private: integer({ mode: 'boolean' }).notNull(),
    name: text().notNull(),
    description: text().notNull(),
  },
  (table) => [
    index('circles_owner_key_idx').on(table.ownerDid, table.key),
    index('circles_group_uri_idx').on(table.groupUri),
  ],
)

export const threads = sqliteTable(
  'threads',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    circleUri: text('circle_uri').$type<AtUriString | SpaceRefString>().notNull(),
    authorDid: text('author_did').$type<DidString>().notNull(),
    title: text().notNull(),
    publishedAt: text('published_at').notNull(),
  },
  (table) => [index('threads_circle_idx').on(table.circleUri, table.publishedAt)],
)

export const posts = sqliteTable(
  'posts',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    threadUri: text('thread_uri').$type<AtUriString>().notNull(),
    replyTo: text('reply_to').$type<AtUriString>(),
    authorDid: text('author_did').$type<DidString>().notNull(),
    text: text().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('posts_thread_idx').on(table.threadUri, table.createdAt)],
)

export const votes = sqliteTable(
  'votes',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    subject: text().$type<AtUriString>().notNull(),
    voterDid: text('voter_did').$type<DidString>().notNull(),
    /** 1 or -1. */
    direction: integer().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('votes_subject_idx').on(table.subject, table.voterDid)],
)

/** Who follows which circle. Who may read a private one is up to its space host. */
export const memberships = sqliteTable(
  'memberships',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    circleUri: text('circle_uri').$type<AtUriString | SpaceRefString>().notNull(),
    did: text().$type<DidString>().notNull(),
  },
  (table) => [
    index('memberships_circle_idx').on(table.circleUri),
    index('memberships_did_idx').on(table.did),
  ],
)

export const overrides = sqliteTable(
  'overrides',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    subject: text().$type<AtUriString>().notNull(),
    authorDid: text('author_did').$type<DidString>().notNull(),
    action: text().notNull(),
    until: text(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('overrides_subject_idx').on(table.subject)],
)

export const handles = sqliteTable(
  'handles',
  {
    did: text().$type<DidString>().primaryKey(),
    handle: text().notNull(),
    resolvedAt: integer('resolved_at').notNull(),
  },
  (table) => [index('handles_handle_idx').on(table.handle)],
)

/** The position in the firehose of each PDS. */
export const publicCursors = sqliteTable('public_cursors', {
  pds: text().primaryKey(),
  cursor: integer().notNull(),
  savedAt: integer('saved_at').notNull(),
})

/** The accounts whose public repos are indexed, and the PDS that each one was read from. */
export const publicRepos = sqliteTable('public_repos', {
  did: text().$type<DidString>().primaryKey(),
  pds: text().notNull(),
})

/** Private circles' spaces, and the revision each one is indexed at. */
export const spaces = sqliteTable('spaces', {
  uri: text().$type<SpaceRefString>().primaryKey(),
  revision: text().notNull(),
})

/** The accounts writing to an indexed space, and the revision of their repo that is indexed. */
export const spaceRepos = sqliteTable(
  'space_repos',
  {
    space: text().$type<SpaceRefString>().notNull(),
    did: text().$type<DidString>().notNull(),
    rev: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.space, table.did] })],
)

/** Who may read a space, as its owner's PDS published it there. See index/updates.ts. */
export const spaceMembers = sqliteTable(
  'space_members',
  {
    uri: text().$type<AtUriString>().primaryKey(),
    space: text().$type<SpaceRefString>().notNull(),
    did: text().$type<DidString>().notNull(),
  },
  (table) => [index('space_members_did_idx').on(table.did, table.space)],
)

/** Spaces worth asking about for an account. Never proof of access. */
export const spaceHints = sqliteTable(
  'space_hints',
  {
    did: text().$type<DidString>().notNull(),
    space: text().$type<SpaceRefString>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.did, table.space] })],
)

/** Signed-in browsers. The cookie holds a random token; only its hash is stored. */
export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  did: text().$type<DidString>().notNull(),
  /** `dev` sessions come from the development account switcher. Production builds ignore them. */
  kind: text({ enum: ['oauth', 'dev'] }).notNull(),
  expiresAt: integer('expires_at').notNull(),
})

/** State of the OAuth client library: sign-ins in progress, and tokens by DID. */
export const oauthStates = sqliteTable('oauth_states', {
  key: text().primaryKey(),
  value: text().notNull(),
  createdAt: integer('created_at').notNull(),
})

export const oauthSessions = sqliteTable('oauth_sessions', {
  did: text().primaryKey(),
  value: text().notNull(),
})
