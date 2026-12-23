import { NodeServices } from '@effect/platform-node'
import { SqliteClient, SqliteMigrator } from '@effect/sql-sqlite-node'
import { Config, Effect, FileSystem, Layer, Path } from 'effect'
import { SqlClient } from 'effect/sql'

/**
 * The index. `record` holds every record as its author wrote it and the views
 * give the JSON its meaning, so a rule about records is written once, here.
 *
 * `space` is part of every record's identity: the URI of the private circle's
 * space, or '' for the public network. Every join compares it, so a record can
 * only refer to records in the same place.
 */
const schema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`CREATE TABLE record (
    uri TEXT PRIMARY KEY,
    space TEXT NOT NULL,
    repo TEXT NOT NULL,
    collection TEXT NOT NULL,
    rkey TEXT NOT NULL,
    cid TEXT NOT NULL,
    -- NULL when the record doesn't match its lexicon. The row stays, because
    -- syncing a repo in a space needs the CID of every record in it.
    value TEXT,
    created_at INTEGER NOT NULL,
    subject TEXT GENERATED ALWAYS AS (value ->> '$.subject') VIRTUAL,
    thread TEXT GENERATED ALWAYS AS (value ->> '$.thread') VIRTUAL,
    circle TEXT GENERATED ALWAYS AS (iif(space = '', value ->> '$.group', space)) VIRTUAL
  ) STRICT`
  yield* sql`CREATE INDEX record_repo ON record (space, repo, collection)`
  yield* sql`CREATE INDEX record_subject ON record (subject) WHERE subject IS NOT NULL`
  yield* sql`CREATE INDEX record_thread ON record (thread) WHERE thread IS NOT NULL`
  yield* sql`CREATE INDEX record_circle ON record (collection, circle)`

  // What the index holds of each repo, public ('') or inside a space.
  yield* sql`CREATE TABLE repo (
    space TEXT NOT NULL,
    did TEXT NOT NULL,
    rev TEXT NOT NULL,
    state BLOB,
    PRIMARY KEY (space, did)
  ) STRICT`
  yield* sql`CREATE TABLE space (
    uri TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    key TEXT NOT NULL,
    rev TEXT
  ) STRICT`
  // Private circles worth asking the space host about for a viewer. A row
  // grants nothing.
  yield* sql`CREATE TABLE candidate (
    viewer TEXT NOT NULL,
    space TEXT NOT NULL,
    PRIMARY KEY (viewer, space)
  ) STRICT`
  yield* sql`CREATE TABLE actor (did TEXT PRIMARY KEY, handle TEXT) STRICT`
  yield* sql`CREATE INDEX actor_handle ON actor (handle)`

  yield* sql`CREATE TABLE session (
    id TEXT PRIMARY KEY,
    did TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT`
  yield* sql`CREATE TABLE oauth_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT`
  yield* sql`CREATE TABLE oauth_session (did TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT`

  // Only the owner can say what a private circle is called: a group record
  // someone else writes into the space means nothing.
  yield* sql`CREATE VIEW circle AS
    SELECT r.uri AS id, r.uri AS group_uri, r.space, r.repo AS owner, r.rkey AS key,
      r.value ->> '$.name' AS name, coalesce(r.value ->> '$.description', '') AS description
    FROM record r
    WHERE r.collection = 'garden.msg.group' AND r.space = '' AND r.value IS NOT NULL
    UNION ALL
    SELECT s.uri, r.uri, s.uri, s.owner, s.key,
      r.value ->> '$.name', coalesce(r.value ->> '$.description', '')
    FROM space s
    JOIN record r ON r.uri = (
      SELECT g.uri FROM record g
      WHERE g.space = s.uri AND g.repo = s.owner
        AND g.collection = 'garden.msg.group' AND g.value IS NOT NULL
      ORDER BY g.rkey LIMIT 1
    )`

  // Following a single thread is a subscription too, but not to the circle.
  yield* sql`CREATE VIEW subscription AS
    SELECT DISTINCT circle, space, repo AS did FROM record
    WHERE collection = 'garden.msg.subscription' AND value IS NOT NULL AND thread IS NULL`

  // The opening post is the author's first post that answers no other post.
  yield* sql`CREATE VIEW thread AS
    SELECT t.uri, t.space, t.circle, t.repo AS author, t.rkey, t.created_at,
      t.value ->> '$.title' AS title,
      (
        SELECT p.uri FROM record p
        WHERE p.thread = t.uri AND p.space = t.space AND p.repo = t.repo
          AND p.collection = 'garden.msg.post' AND p.value ->> '$.replyTo' IS NULL
        ORDER BY p.created_at, p.rkey LIMIT 1
      ) AS opening
    FROM record t
    WHERE t.collection = 'garden.msg.thread' AND t.value IS NOT NULL`

  // A reply to something that isn't a comment in the same thread is shown as
  // an answer to the thread itself.
  yield* sql`CREATE VIEW comment AS
    SELECT p.uri, p.space, p.thread, p.repo AS author, p.created_at,
      p.value ->> '$.textContent' AS text,
      (
        SELECT q.uri FROM record q
        WHERE q.uri = p.value ->> '$.replyTo' AND q.space = p.space
          AND q.collection = 'garden.msg.post' AND q.thread = p.thread AND q.uri IS NOT t.opening
      ) AS parent
    FROM record p
    JOIN thread t ON t.uri = p.thread AND t.space = p.space
    WHERE p.collection = 'garden.msg.post' AND p.uri IS NOT t.opening`

  // One vote per person and subject: the newest.
  yield* sql`CREATE VIEW vote AS
    SELECT v.uri, v.space, v.subject, v.repo AS voter,
      iif(v.value ->> '$.direction' = 'down', -1, 1) AS value
    FROM record v
    WHERE v.collection = 'garden.msg.recommend' AND v.subject IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM record n
      WHERE n.subject = v.subject AND n.space = v.space AND n.repo = v.repo
        AND n.collection = v.collection
        AND (n.created_at, n.rkey) > (v.created_at, v.rkey)
    )`
})

const migrations = SqliteMigrator.layer({
  loader: SqliteMigrator.fromRecord({ '0001_index': schema }),
})

export const layerMemory = migrations.pipe(
  Layer.provideMerge(SqliteClient.layer({ filename: ':memory:' })),
)

export const layer = migrations.pipe(
  Layer.provideMerge(
    Layer.unwrap(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const filename = yield* Config.String('DATABASE_FILE').pipe(
          Config.withDefault('.data/index.sqlite'),
        )
        yield* fs.makeDirectory(path.dirname(filename), { recursive: true })
        return SqliteClient.layer({ filename })
      }),
    ),
  ),
  Layer.provide(NodeServices.layer),
)
