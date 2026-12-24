import 'server-only'

import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { env } from 'virtual:solid-env/server'

function open(path: string): NodeSQLiteDatabase {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const client = new DatabaseSync(path)
  client.exec('PRAGMA journal_mode = WAL')
  // Otherwise each write waits for the disk, and holds up every request: the
  // server stood still for seconds while it caught up with the PDS. A power cut
  // can now undo the last writes, but not damage the file.
  client.exec('PRAGMA synchronous = NORMAL')
  client.exec('PRAGMA busy_timeout = 5000')
  const database = drizzle({ client })
  migrate(database, { migrationsFolder: resolve('drizzle') })
  return database
}

export const db = open(env.DATABASE_PATH)
