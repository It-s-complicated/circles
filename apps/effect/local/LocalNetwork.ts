import { mockResolvers, TestPds, TestPlc } from '@atproto/dev-env'
import { Hex } from 'effect/encoding'
import { SecureRandom } from 'effect/crypto'
import { Config, Context, Effect, FileSystem, Layer, Path, Schema } from 'effect'
import { devPassword } from './seed/world.ts'

const lexiconAuthority = {
  handle: 'lexicons.test',
  email: 'lexicons@example.test',
  password: devPassword,
}

export class LocalNetworkError extends Schema.TaggedError<
  LocalNetworkError,
  { readonly brand: unique symbol }
>()('LocalNetworkError', { step: Schema.String, cause: Schema.Defect() }) {}

const attempt = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new LocalNetworkError({ step, cause }) })

/** What has to stay the same between runs for the stored accounts to keep working. */
const NetworkState = Schema.fromJsonString(
  Schema.Struct({
    rotationKey: Schema.String,
    jwtSecret: Schema.String,
    adminPassword: Schema.String,
    lexiconAuthority: Schema.optionalKey(Schema.String),
  }),
)

const PlcEntry = Schema.fromJsonString(Schema.Struct({ did: Schema.String, op: Schema.Any }))

/**
 * A PLC directory and a PDS with Spaces on this machine, from the packages
 * atproto itself is tested with. Both keep their data in `DATA_DIR`, so
 * deleting that directory resets the whole network, never half of it.
 */
export class LocalNetwork extends Context.Service<
  LocalNetwork,
  {
    readonly plcUrl: string
    /** Where the PDS listens on this machine. */
    readonly pdsUrl: string
    /** Origin browsers and other servers use for the PDS. It is the OAuth issuer. */
    readonly pdsPublicUrl: string
  }
>()('circles-effect/local/LocalNetwork') {
  static readonly layer = Layer.effect(
    LocalNetwork,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = path.resolve(yield* Config.String('DATA_DIR').pipe(Config.withDefault('.data')))
      const plcPort = yield* Config.Port('PLC_PORT').pipe(Config.withDefault(3202))
      const pdsPort = yield* Config.Port('PDS_PORT').pipe(Config.withDefault(3201))
      const pdsPublicUrl = yield* Config.URL('PDS_PUBLIC_URL').pipe(
        Config.withDefault(new URL(`http://localhost:${pdsPort}`)),
      )

      const pdsDirectory = path.join(root, 'pds')
      const stateFile = path.join(root, 'network.json')
      const plcFile = path.join(root, 'plc.jsonl')
      yield* fs.makeDirectory(pdsDirectory, { recursive: true })

      const readState = fs
        .readFileString(stateFile)
        .pipe(Effect.flatMap(Schema.decodeEffect(NetworkState)))
      const writeState = (state: typeof NetworkState.Type) =>
        Schema.encodeEffect(NetworkState)(state).pipe(
          Effect.flatMap((json) => fs.writeFileString(stateFile, json, { mode: 0o600 })),
        )
      const { randomBytes } = yield* SecureRandom.SecureRandom
      const secret = randomBytes(32).pipe(Effect.map(Hex.encode))

      if (!(yield* fs.exists(stateFile))) {
        const rotationKey = yield* secret
        const jwtSecret = yield* secret
        const adminPassword = yield* secret
        yield* writeState({ rotationKey, jwtSecret, adminPassword })
      }
      let state = yield* readState

      const plc = yield* Effect.acquireRelease(
        attempt('start the PLC directory', () => TestPlc.create({ port: plcPort })),
        (server) => Effect.promise(() => server.close()),
      )
      yield* persistPlc(plc, plcFile)

      const publicHost = pdsPublicUrl.protocol === 'https:' ? pdsPublicUrl.host : 'localhost'
      const startPds = (lexiconDidAuthority: string | undefined) =>
        Effect.acquireRelease(
          attempt('start the PDS', () =>
            TestPds.create({
              port: pdsPort,
              hostname: publicHost,
              serviceDid: `did:web:${encodeURIComponent(publicHost)}`,
              serviceName: 'Circles local PDS',
              serviceHandleDomains: ['.test'],
              dataDirectory: pdsDirectory,
              blobstoreDiskLocation: path.join(pdsDirectory, 'blobs'),
              didPlcUrl: plc.url,
              lexiconDidAuthority,
              plcRotationKeyK256PrivateKeyHex: state.rotationKey,
              jwtSecret: state.jwtSecret,
              adminPassword: state.adminPassword,
              // The test server names stand-ins for these, which the PDS would call.
              bskyAppViewUrl: undefined,
              bskyAppViewDid: undefined,
              modServiceUrl: undefined,
              modServiceDid: undefined,
              homeUrl: undefined,
              supportUrl: undefined,
              termsOfServiceUrl: undefined,
              privacyPolicyUrl: undefined,
            }),
          ),
          (server) => Effect.promise(() => server.close()),
        ).pipe(
          // The PDS can pass requests on to any service, with an HTTP client of its
          // own that `stayLocal` doesn't see. Nothing here uses that.
          Effect.tap((pds) => Effect.promise(() => pds.ctx.proxyAgent.destroy())),
          // `.test` handles have no DNS, so resolve them on the PDS itself.
          Effect.tap((pds) =>
            Effect.sync(() => {
              const { handle: handles } = pds.ctx.idResolver
              mockResolvers(pds.ctx.idResolver, pds)
              const resolve = handles.resolve.bind(handles)
              // Any other handle would be looked up in the real DNS.
              handles.resolve = (handle) =>
                handle.endsWith('.test') ? resolve(handle) : Promise.resolve(undefined)
            }),
          ),
        )

      // The PDS is configured with the DID of the account that holds the
      // lexicons, so the first run starts it once just to create that account.
      if (state.lexiconAuthority === undefined) {
        const { data } = yield* startPds(undefined).pipe(
          Effect.flatMap((pds) =>
            attempt('create the lexicon authority', () =>
              pds.getAgent().createAccount(lexiconAuthority),
            ),
          ),
          Effect.scoped,
        )
        state = { ...state, lexiconAuthority: data.did }
        yield* writeState(state)
      }
      const pds = yield* startPds(state.lexiconAuthority)
      yield* publishLexicons(pds)

      return LocalNetwork.of({
        plcUrl: plc.url,
        pdsUrl: `http://localhost:${pdsPort}`,
        pdsPublicUrl: pdsPublicUrl.origin,
      })
    }),
  )
}

/**
 * `TestPlc` keeps its operations in memory. Log each accepted one to a file and
 * replay the file on start, so DIDs outlive a restart like the PDS data does.
 */
const persistPlc = Effect.fnUntraced(function* (plc: TestPlc, file: string) {
  const fs = yield* FileSystem.FileSystem
  const { db } = plc.ctx
  if (yield* fs.exists(file)) {
    const lines = (yield* fs.readFileString(file)).split('\n').filter((line) => line !== '')
    for (const line of lines) {
      const { did, op } = yield* Schema.decodeEffect(PlcEntry)(line)
      yield* attempt(`replay ${did}`, () => db.validateAndAddOp(did, op))
    }
  }
  const context = yield* Effect.context<never>()
  const accept = db.validateAndAddOp.bind(db)
  db.validateAndAddOp = (did, op) =>
    accept(did, op).then(() =>
      Schema.encodeEffect(PlcEntry)({ did, op }).pipe(
        Effect.flatMap((line) => fs.writeFileString(file, `${line}\n`, { flag: 'a' })),
        Effect.runPromiseWith(context),
      ),
    )
})

/**
 * Publishes the shared lexicons to the local lexicon authority account, where the local
 * PDS looks them up instead of using DNS. The OAuth server needs the space type
 * to know which collections a `space:` scope covers.
 */
const publishLexicons = Effect.fnUntraced(function* (pds: TestPds) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.resolve('../../packages/lexicons/definitions')
  const agent = pds.getAgent()
  yield* attempt('sign in as the lexicon authority', () =>
    agent.login({ identifier: lexiconAuthority.handle, password: lexiconAuthority.password }),
  )
  const Lexicon = Schema.fromJsonString(
    Schema.StructWithRest(Schema.Struct({ id: Schema.String }), [
      Schema.Record(Schema.String, Schema.Any),
    ]),
  )
  const files = yield* fs.readDirectory(root, { recursive: true })
  yield* Effect.forEach(
    files.filter((file) => file.endsWith('.json')),
    Effect.fnUntraced(function* (file) {
      const record = yield* fs
        .readFileString(path.join(root, file))
        .pipe(Effect.flatMap(Schema.decodeEffect(Lexicon)))
      yield* attempt(`publish ${record.id}`, () =>
        agent.com.atproto.repo.putRecord({
          repo: agent.assertDid,
          collection: 'com.atproto.lexicon.schema',
          rkey: record.id,
          record: { $type: 'com.atproto.lexicon.schema', ...record },
        }),
      )
    }),
    { concurrency: 1, discard: true },
  )
})
