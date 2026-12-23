import { NodeServices } from '@effect/platform-node'
import { assert, layer } from '@effect/vitest'
import { Effect, FileSystem, Path } from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { devPassword } from '@circles/network/world'

layer(NodeServices.layer, { excludeTestServices: true, timeout: '60 seconds' })('build', (it) => {
  it.effect('has no way to sign in without a password, whatever the environment says', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: 'circles-effect-build-' })
      const exitCode = yield* spawner.exitCode(
        ChildProcess.make('vp', ['build', '--mode', 'development'], {
          env: { NODE_ENV: 'development', BUILD_DIR: directory },
          extendEnv: true,
        }),
      )
      assert.strictEqual(exitCode, 0)

      const files = (yield* fs.readDirectory(directory, { recursive: true })).filter((file) =>
        file.endsWith('.js'),
      )
      assert.isAtLeast(files.length, 2)
      for (const file of files) {
        const code = yield* fs.readFileString(path.join(directory, file))
        for (const trace of [devPassword, 'dev/sign-in', 'rngesus', 'PasswordSession']) {
          assert.notInclude(code, trace, file)
        }
      }
    }),
  )
})
