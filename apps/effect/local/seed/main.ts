import { NodeRuntime } from '@effect/platform-node'
import { Config, Effect } from 'effect'
import { seed } from './seed.ts'

/** `pnpm seed`: fills in what's missing on the PDS that `pnpm dev` is running. */
const main = Effect.gen(function* () {
  const pdsUrl = yield* Config.URL('PDS_URL').pipe(
    Config.withDefault(new URL('http://localhost:3201')),
  )
  const publicUrl = yield* Config.URL('PUBLIC_URL').pipe(
    Config.withDefault(new URL('http://127.0.0.1:3200')),
  )
  yield* seed({ pdsUrl: pdsUrl.origin, publicUrl: publicUrl.origin })
  yield* Effect.log('Seeded')
})

main.pipe(NodeRuntime.runMain)
