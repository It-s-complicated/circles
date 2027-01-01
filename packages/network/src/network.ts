import './no-web-storage.ts'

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
  /** Another PDS with the same PLC directory, if it was asked for. */
  second?: {
    pdsUrl: string
    /** Turns only this one off, as if its server went away. */
    stop(): Promise<void>
    start(): Promise<void>
  }
  close(): Promise<void>
}

export type NetworkOptions = {
  /** Holds the PLC log, the PDS databases and its secrets. Delete it to start over. */
  dataDir: string
  plcPort: number
  pdsPort: number
  /** The PDS's https origin behind a proxy. Default: http://localhost with its port. */
  pdsOrigin?: string | undefined
  /** Starts a second PDS here, for names that end in `.elsewhere`. */
  secondPdsPort?: number | undefined
}

/** What has to stay the same between runs for the stored accounts to keep working. */
type Secrets = {
  rotationKey: string
  jwtSecret: string
  adminPassword: string
}
type State = Secrets & {
  /** The DID of the account that holds the lexicons. */
  lexiconAuthority?: string
  second?: Secrets
}

const LEXICON_ACCOUNT = {
  handle: 'lexicons.test',
  email: 'lexicons@example.test',
  password: devPassword,
}
const LEXICONS = new URL('../../lexicons/definitions/', import.meta.url)

const secret = () => randomBytes(32).toString('hex')
const newSecrets = (): Secrets => ({
  rotationKey: secret(),
  jwtSecret: secret(),
  adminPassword: secret(),
})

type PdsOptions = {
  port: number
  hostname: string
  serviceDid: `did:web:${string}`
  serviceHandleDomains: string[]
  serviceName: string
}

/** Runs a PLC directory and one or two PDSes with Spaces that know nothing about the public atproto network. */
export async function startNetwork(options: NetworkOptions): Promise<Network> {
  const { dataDir, pdsPort, plcPort, secondPdsPort } = options
  await mkdir(dataDir, { recursive: true })
  const stateFile = join(dataDir, 'network.json')
  const saveState = (value: State) =>
    writeFile(stateFile, JSON.stringify(value), { mode: 0o600 }).then(() => value)
  let state: State = existsSync(stateFile)
    ? JSON.parse(await readFile(stateFile, 'utf8'))
    : await saveState(newSecrets())

  // Closes what it holds in reverse, also when something here fails.
  await using starting = new AsyncDisposableStack()
  // `create` passes `db` on to the PLC server, though its type doesn't list it.
  const plcOptions = { port: plcPort, db: await PlcFileDatabase.open(join(dataDir, 'plc.jsonl')) }
  const plc = starting.use(await TestPlc.create(plcOptions))

  /** The PDSes that are running, by the directory of their data. */
  const running = new Map<string, TestPds>()
  const startPds = async (name: string, secrets: Secrets, env: PdsOptions) => {
    const directory = join(dataDir, name)
    await mkdir(join(directory, 'blobs'), { recursive: true })
    const pds = await TestPds.create({
      ...env,
      didPlcUrl: plc.url,
      dataDirectory: directory,
      blobstoreDiskLocation: join(directory, 'blobs'),
      // The defaults are printed in the package's source.
      plcRotationKeyK256PrivateKeyHex: secrets.rotationKey,
      jwtSecret: secrets.jwtSecret,
      adminPassword: secrets.adminPassword,
      lexiconDidAuthority: state.lexiconAuthority,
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
    running.set(name, pds)
    // Names here have no DNS, which would lead to the PDS of an account. So this asks each of them.
    pds.ctx.idResolver.handle.resolve = async (handle) => {
      if (!isHandleString(handle)) return undefined
      for (const { ctx } of running.values()) {
        // oxlint-disable-next-line no-await-in-loop -- there are two at most
        const account = await ctx.accountManager.getAccount(handle)
        if (account) return account.did
      }
      return undefined
    }
    return pds
  }
  const stopPds = async (name: string) => {
    const pds = running.get(name)
    running.delete(name)
    await pds?.close()
  }

  const host = options.pdsOrigin ? new URL(options.pdsOrigin).host : 'localhost'
  const startFirst = () =>
    startPds('pds', state, {
      port: pdsPort,
      hostname: host,
      serviceDid: `did:web:${encodeURIComponent(host)}`,
      serviceHandleDomains: ['.test'],
      serviceName: 'Circles local PDS',
    })
  starting.defer(() => stopPds('pds'))
  let pds = await startFirst()
  // A PDS is configured with the DID of the account that holds the lexicons,
  // so the first run starts it once just to create that account.
  if (!state.lexiconAuthority) {
    const { data } = await pds.getAgent().createAccount(LEXICON_ACCOUNT)
    state = await saveState({ ...state, lexiconAuthority: data.did })
    await stopPds('pds')
    pds = await startFirst()
  }
  await publishLexicons(pds)

  const network: Network = {
    plcUrl: plc.url,
    pdsUrl: pds.url,
    pdsPublicUrl: options.pdsOrigin ?? pds.url,
    close: () => started.disposeAsync(),
  }
  if (secondPdsPort) {
    const secrets = state.second ?? newSecrets()
    if (!state.second) state = await saveState({ ...state, second: secrets })
    const start = async () => {
      await startPds('pds-second', secrets, {
        port: secondPdsPort,
        hostname: 'localhost',
        // The first one is `localhost`, and each needs a DID of its own.
        serviceDid: `did:web:localhost%3A${secondPdsPort}`,
        serviceHandleDomains: ['.elsewhere'],
        serviceName: 'Circles second PDS',
      })
    }
    starting.defer(() => stopPds('pds-second'))
    await start()
    network.second = {
      pdsUrl: `http://localhost:${secondPdsPort}`,
      stop: () => stopPds('pds-second'),
      start,
    }
  }
  const started = starting.move()
  return network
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
