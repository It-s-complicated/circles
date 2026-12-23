import { NodeRuntime, NodeServices } from '@effect/platform-node'
import { Config, Effect, FileSystem, Layer, Path, Schedule, Schema } from 'effect'
import { SecureRandom } from 'effect/crypto'
import { FetchHttpClient, HttpClient } from 'effect/http'
import { ChildProcess } from 'effect/process'
import { LocalNetwork } from './LocalNetwork.ts'
import { seed } from './seed/seed.ts'
import { shortcutsVariable, takeShortcuts } from './shortcuts.ts'

/**
 * `pnpm dev`: a PLC directory, a PDS with Spaces and the app, all on this
 * machine. The first run also seeds them.
 *
 * With `--built` it runs what `pnpm build` made instead of the dev server. The
 * pull request previews start this way.
 */
const isBuilt = process.argv.includes('--built')
const [command, ...args] = isBuilt ? ['node', 'server.ts'] : ['vp', 'dev']

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { pdsPublicUrl, pdsUrl, plcUrl } = yield* LocalNetwork
  const port = yield* Config.Port('PORT').pipe(Config.withDefault(3200))
  const local = `http://127.0.0.1:${port}`
  const publicUrl = (yield* Config.URL('PUBLIC_URL').pipe(Config.withDefault(new URL(local))))
    .origin
  const dataDirectory = path.resolve(
    yield* Config.String('DATA_DIR').pipe(Config.withDefault('.data')),
  )

  const shortcuts =
    publicUrl.startsWith('https:') || pdsPublicUrl.startsWith('https:')
      ? { [publicUrl]: local, [pdsPublicUrl]: pdsUrl }
      : undefined
  if (shortcuts !== undefined) takeShortcuts(shortcuts)

  // Only the first run seeds by itself. What people changed or removed since
  // then stays that way.
  const seeded = path.join(dataDirectory, 'seeded')
  if (!(yield* fs.exists(seeded))) {
    yield* Effect.log('Filling the local network with people and circles')
    yield* seed({ pdsUrl, publicUrl })
    yield* fs.writeFileString(seeded, '')
  }

  const app = yield* ChildProcess.make(command, args, {
    env: {
      NODE_ENV: isBuilt ? 'production' : 'development',
      PORT: `${port}`,
      PUBLIC_URL: publicUrl,
      // Vite only answers to names it knows.
      __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: new URL(publicUrl).hostname,
      PDS_URL: pdsPublicUrl,
      PDS_INTERNAL_URL: pdsUrl,
      PLC_URL: plcUrl,
      ALLOW_PRIVATE_HOSTS: 'true',
      DATABASE_FILE: path.join(dataDirectory, 'index.db'),
      ...(shortcuts !== undefined && {
        [shortcutsVariable]: yield* encodeJson(shortcuts),
        NODE_OPTIONS: `--import=${path.resolve('local/shortcuts.ts')}`,
      }),
    },
    extendEnv: true,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  // The app starts with its first request, so make that one now.
  yield* HttpClient.get(`${local}/api/session`).pipe(
    Effect.retry(Schedule.spaced('300 millis')),
    Effect.andThen(Effect.log(`Ready at ${publicUrl}`)),
    Effect.forkScoped,
  )
  yield* app.exitCode
})

main.pipe(
  Effect.scoped,
  Effect.provide(
    LocalNetwork.layer.pipe(
      Layer.provideMerge([NodeServices.layer, FetchHttpClient.layer, SecureRandom.layerWebCrypto]),
    ),
  ),
  NodeRuntime.runMain,
)
