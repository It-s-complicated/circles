import { type Network, startNetwork } from '@circles/network/network'
import { Config, Context, Effect, FileSystem, Layer } from 'effect'

/** A PLC directory and a PDS per test worker, away from the ports of `pnpm dev`. */
export class LocalNetwork extends Context.Service<LocalNetwork, Network>()(
  'circles-effect/tests/support/LocalNetwork',
) {
  static readonly layer = Layer.effect(
    LocalNetwork,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dataDir = yield* fs.makeTempDirectoryScoped({ prefix: 'circles-effect-' })
      const worker = (yield* Config.Int('VITEST_POOL_ID').pipe(Config.withDefault(1))) % 8
      return yield* Effect.acquireRelease(
        Effect.promise(() =>
          startNetwork({ dataDir, plcPort: 3220 + worker * 2, pdsPort: 3221 + worker * 2 }),
        ),
        (network) => Effect.promise(() => network.close()),
      )
    }),
  )
}
