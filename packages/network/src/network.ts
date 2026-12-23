import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { glob, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TestPds, TestPlc } from '@atproto/dev-env'
import { isHandleString } from '@atproto/lex'

import './local-only.ts'
import { PlcFileDatabase } from './plc-database.ts'
import { devPassword } from './world.ts'

export type Network = {
  plcUrl: string
  /** Where this machine reaches the PDS. */
  pdsUrl: string
  /** Where browsers and DID documents have it. The same, unless it's behind a proxy. */
  pdsPublicUrl: string
  close(): Promise<void>
}

export type NetworkOptions = {
  /** Holds the PLC log, the PDS databases and its secrets. Delete it to start over. */
  dataDir: string
  plcPort: number
  pdsPort: number
  /** The PDS's https origin behind a proxy. Default: http://localhost with its port. */
  pdsOrigin?: string | undefined
}

/** What has to stay the same between runs for the stored accounts to keep working. */
type State = {
  rotationKey: string
  jwtSecret: string
  adminPassword: string
  /** The DID of the account that holds the lexicons. */
  lexiconAuthority?: string
}

const LEXICON_ACCOUNT = {
  handle: 'lexicons.test',
  email: 'lexicons@example.test',
  password: devPassword,
}
const LEXICONS = new URL('../../lexicons/definitions/', import.meta.url)

const secret = () => randomBytes(32).toString('hex')

/** Runs a PLC directory and a PDS with Spaces that know nothing about the public atproto network. */
export async function startNetwork(options: NetworkOptions): Promise<Network> {
  const { dataDir, pdsPort, plcPort } = options
  const pdsDir = join(dataDir, 'pds')
  await mkdir(join(pdsDir, 'blobs'), { recursive: true })
  const stateFile = join(dataDir, 'network.json')
  const saveState = (value: State) =>
    writeFile(stateFile, JSON.stringify(value), { mode: 0o600 }).then(() => value)
  let state: State = existsSync(stateFile)
    ? JSON.parse(await readFile(stateFile, 'utf8'))
    : await saveState({ rotationKey: secret(), jwtSecret: secret(), adminPassword: secret() })

  // `create` passes `db` on to the PLC server, though its type doesn't list it.
  const plcOptions = { port: plcPort, db: await PlcFileDatabase.open(join(dataDir, 'plc.jsonl')) }
  const plc = await TestPlc.create(plcOptions)

  const startPds = async (lexiconDidAuthority?: string) => {
    const host = options.pdsOrigin ? new URL(options.pdsOrigin).host : 'localhost'
    const pds = await TestPds.create({
      port: pdsPort,
      hostname: host,
      serviceDid: `did:web:${encodeURIComponent(host)}`,
      didPlcUrl: plc.url,
      dataDirectory: pdsDir,
      blobstoreDiskLocation: join(pdsDir, 'blobs'),
      // The defaults are printed in the package's source.
      plcRotationKeyK256PrivateKeyHex: state.rotationKey,
      jwtSecret: state.jwtSecret,
      adminPassword: state.adminPassword,
      lexiconDidAuthority,
      serviceHandleDomains: ['.test'],
      serviceName: 'Circles local PDS',
      crawlers: [],
      // The package names stand-ins for these. Nothing here uses them.
      bskyAppViewUrl: undefined,
      bskyAppViewDid: undefined,
      modServiceUrl: undefined,
      modServiceDid: undefined,
      logoUrl: undefined,
      homeUrl: undefined,
      termsOfServiceUrl: undefined,
      privacyPolicyUrl: undefined,
      supportUrl: undefined,
    })
    // `.test` handles have no DNS. Every handle here belongs to this PDS.
    pds.ctx.idResolver.handle.resolve = async (handle) =>
      isHandleString(handle) ? (await pds.ctx.accountManager.getAccount(handle))?.did : undefined
    return pds
  }

  try {
    // The PDS is configured with the DID of the account that holds the lexicons,
    // so the first run starts it once just to create that account.
    if (!state.lexiconAuthority) {
      const pds = await startPds()
      try {
        const { data } = await pds.getAgent().createAccount(LEXICON_ACCOUNT)
        state = await saveState({ ...state, lexiconAuthority: data.did })
      } finally {
        await pds.close()
      }
    }
    const pds = await startPds(state.lexiconAuthority)
    try {
      await publishLexicons(pds)
    } catch (error) {
      await pds.close()
      throw error
    }
    return {
      plcUrl: plc.url,
      pdsUrl: pds.url,
      pdsPublicUrl: options.pdsOrigin ?? pds.url,
      async close() {
        await pds.close()
        await plc.close()
      },
    }
  } catch (error) {
    await plc.close()
    throw error
  }
}

/**
 * Publishes the shared lexicons where the PDS looks them up, instead of asking
 * DNS. It needs the space type to know which collections a bare OAuth `space:`
 * scope covers.
 */
async function publishLexicons(pds: TestPds): Promise<void> {
  const agent = pds.getAgent()
  await agent.login({ identifier: LEXICON_ACCOUNT.handle, password: LEXICON_ACCOUNT.password })
  for await (const file of glob('**/*.json', { cwd: LEXICONS })) {
    const lexicon: { id: string } = JSON.parse(await readFile(new URL(file, LEXICONS), 'utf8'))
    await agent.com.atproto.repo.putRecord({
      repo: agent.assertDid,
      collection: 'com.atproto.lexicon.schema',
      rkey: lexicon.id,
      record: { $type: 'com.atproto.lexicon.schema', ...lexicon },
    })
  }
}
