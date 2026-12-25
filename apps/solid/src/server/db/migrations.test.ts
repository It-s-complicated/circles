import { cp, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { expect, it } from 'vite-plus/test'

const SEVERAL_PDSES = '20261225075503_follow_several_pdses'

it('drops public records that no PDS is known for, and keeps private ones', async () => {
  const before = await mkdtemp(join(tmpdir(), 'circles-migrations-'))
  try {
    for (const name of await readdir('drizzle')) {
      if (name < SEVERAL_PDSES)
        await cp(join('drizzle', name), join(before, name), { recursive: true })
    }
    const client = new DatabaseSync(':memory:')
    const db = drizzle({ client })
    migrate(db, { migrationsFolder: before })
    const tables = {
      circles: `(uri, group_uri, owner_did, key, private, name, description)
        VALUES (?1, ?1, 'did:plc:a', 'k', 0, 'n', 'd')`,
      threads: `(uri, circle_uri, author_did, title, published_at)
        VALUES (?1, 'c', 'did:plc:a', 't', 'now')`,
      posts: `(uri, thread_uri, author_did, text, created_at)
        VALUES (?1, 't', 'did:plc:a', 't', 'now')`,
      votes: `(uri, subject, voter_did, direction, created_at)
        VALUES (?1, 's', 'did:plc:a', 1, 'now')`,
      memberships: "(uri, circle_uri, did) VALUES (?1, 'c', 'did:plc:a')",
      overrides: `(uri, subject, author_did, action, created_at)
        VALUES (?1, 's', 'did:plc:a', 'hide', 'now')`,
    }
    const kept = 'at:space/did:plc:a/circle/k/did:plc:a/record/r'
    for (const [table, values] of Object.entries(tables)) {
      const insert = client.prepare(`INSERT INTO ${table} ${values}`)
      for (const uri of ['at://did:plc:a/record/r', kept]) insert.run(uri)
    }
    migrate(db, { migrationsFolder: 'drizzle' })
    for (const table of Object.keys(tables)) {
      const column = table === 'circles' ? 'group_uri' : 'uri'
      const rows = client.prepare(`SELECT ${column} AS uri FROM ${table}`).all()
      expect({ table, uris: rows.map(({ uri }) => uri) }).toEqual({ table, uris: [kept] })
    }
  } finally {
    await rm(before, { recursive: true })
  }
})
