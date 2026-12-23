import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isHandleString } from '@atproto/lex'
import { TestPds, TestPlc } from '@atproto/dev-env'

import { PlcFileDatabase } from './plc-database.ts'

export type LocalNetwork = {
  plcUrl: string
  /** Where this machine reaches the PDS. DID documents name `publicUrl` instead when it differs. */
  pdsUrl: string
  close(): Promise<void>
}

export type LocalNetworkOptions = {
  /** Holds the PLC log, the PDS databases and its secrets. Delete it to start over. */
  dataDir: string
  plcPort: number
  pdsPort: number
  /** The PDS's https host (with its port, if any) behind a proxy. Default: http://localhost. */
  publicHost?: string
}

/**
 * Permission prompts look up space types for display. Naming an authority that
 * the local PLC does not know makes that lookup fail locally, instead of asking
 * public DNS for `_lexicon.circles.einzelmensch.de`.
 */
const NO_LEXICON_AUTHORITY = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'

/** Runs a PLC directory and a PDS that know nothing about the public atproto network. */
export async function startLocalNetwork(options: LocalNetworkOptions): Promise<LocalNetwork> {
  const pdsDir = join(options.dataDir, 'pds')
  await mkdir(join(pdsDir, 'blobs'), { recursive: true })

  /** A random secret that stays the same across restarts. */
  const secret = async (name: string): Promise<string> => {
    const file = join(options.dataDir, name)
    if (!existsSync(file)) {
      await writeFile(file, randomBytes(32).toString('hex'), { mode: 0o600 })
    }
    return readFile(file, 'utf8')
  }

  // `create` passes `db` on to the PLC server, though its type doesn't list it.
  const plcOptions = {
    port: options.plcPort,
    db: await PlcFileDatabase.open(join(options.dataDir, 'plc.jsonl')),
  }
  const plc = await TestPlc.create(plcOptions)

  const pds = await TestPds.create({
    port: options.pdsPort,
    hostname: options.publicHost ?? 'localhost',
    serviceDid: `did:web:${encodeURIComponent(options.publicHost ?? 'localhost')}`,
    didPlcUrl: plc.url,
    dataDirectory: pdsDir,
    blobstoreDiskLocation: join(pdsDir, 'blobs'),
    // The defaults are printed in the package's source.
    plcRotationKeyK256PrivateKeyHex: await secret('rotation-key'),
    jwtSecret: await secret('jwt-secret'),
    adminPassword: await secret('admin-password'),
    lexiconDidAuthority: NO_LEXICON_AUTHORITY,
    serviceHandleDomains: ['.test'],
    serviceName: 'Circles local PDS',
    primaryColor: '#3a45d6',
    logoUrl: undefined,
    homeUrl: undefined,
    termsOfServiceUrl: undefined,
    privacyPolicyUrl: undefined,
    supportUrl: undefined,
    crawlers: [],
  })
  // `.test` handles have no DNS. Every handle here belongs to this PDS.
  pds.ctx.idResolver.handle.resolve = async (handle) =>
    isHandleString(handle) ? (await pds.ctx.accountManager.getAccount(handle))?.did : undefined

  return {
    plcUrl: plc.url,
    pdsUrl: pds.url,
    async close() {
      await pds.close()
      await plc.close()
    },
  }
}
