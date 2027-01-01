import { availableParallelism } from 'node:os'
import { strict } from '@effect/tsgo/oxlint-presets'
import tailwindcss from '@tailwindcss/vite'
import { plugin as effectUi } from 'effect/ui/html/HtmlServerVite'
import { markdown } from 'effect/ui/html/MarkdownVite'
import { defineConfig } from 'vite-plus'

// The build test has its own, so it never replaces what `pnpm build` made.
// oxlint-disable-next-line effecttsgo/process-env -- a Vite config is read outside of any Effect
const outDir = process.env['BUILD_DIR'] ?? 'dist'

export default defineConfig({
  // Lets the shared tests run a second dev server.
  // oxlint-disable-next-line effecttsgo/process-env -- see above
  cacheDir: process.env['VITE_CACHE_DIR'] ?? 'node_modules/.vite',
  server: {
    host: '127.0.0.1',
    port: 3200,
    strictPort: true,
    watch: { ignored: ['**/.data/**'] },
    // Vite serves any file below the root by default. That includes the index
    // with the private circles and the sessions.
    fs: {
      allow: [
        'src',
        'assets',
        'node_modules',
        '../../docs',
        '../../node_modules',
        '../../packages/network/src/world.ts',
      ],
    },
  },
  build: { outDir: `${outDir}/client` },
  plugins: [
    {
      name: 'quick-switch',
      // Follows the command, not `NODE_ENV` or a mode, so no setting can bring
      // the password-free sign-in into a build.
      config: (_config, { command }) => ({
        define: { 'import.meta.env.QUICK_SWITCH': command === 'serve' },
      }),
    },
    effectUi({ entry: '/src/entry.server.ts', serverOutDir: `${outDir}/server` }),
    markdown(),
    tailwindcss(),
  ],
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    // The tests talk to a real PDS, which takes a while on a small machine.
    testTimeout: 60_000,
    // Each worker has ports of its own, and there are eight sets of them. Otherwise the default.
    maxWorkers: Math.min(8, Math.max(1, availableParallelism() - 1)),
  },
  staged: { '*': 'effect-tsgo vp check --fix' },
  fmt: {
    singleQuote: true,
    semi: false,
    ignorePatterns: ['lexicons/**', 'src/lexicons/**', 'pnpm-lock.yaml'],
    experimentalTailwindcss: { stylesheet: './src/style.css', functions: ['class'] },
  },
  lint: {
    // Every Effect rule that is on by default, as an error.
    extends: [strict],
    ignorePatterns: ['dist/**', 'src/lexicons/**'],
    categories: { correctness: 'error' },
    // Off by default, and worth having here. The other optional rules are about
    // style (`effect/Array` over array methods, one import style over another)
    // or contradict the official examples (no static layer on a service).
    rules: Object.fromEntries(
      [
        // Errors keep their types.
        'any-unknown-in-error-context',
        'effect-try-without-catch',
        'extends-native-error',
        'instance-of-schema',
        'prefer-schema-tagged-error',
        'unsafe-effect-type-assertion',
        // Wiring.
        'deterministic-keys',
        'missing-effect-service-dependency',
        'provide-merge-all-to-array',
        'service-not-as-class',
        'strict-effect-provide',
        // Say how much runs at once, and keep it interruptible.
        'missing-concurrency-option',
        'new-promise',
        'promise-all-in-effect',
        'promise-race-in-effect',
        // Data from outside is decoded.
        'global-json',
        'global-json-in-effect',
        'sql-tagged-row-type-to-sql-schema',
        // Platform access goes through services, so tests can replace it.
        'crypto-random-uuid',
        'crypto-random-uuid-in-effect',
        'global-console',
        'global-console-in-effect',
        'global-date',
        'global-date-in-effect',
        'global-fetch-in-effect',
        'global-random',
        'global-random-in-effect',
        'global-timers',
        'global-timers-in-effect',
        'node-builtin-import',
        'process-env',
        'process-env-in-effect',
        // Readable generators.
        'effect-do-notation',
        'for-loop-push-to-for-each',
        'map-map-error-to-map-both',
        'nested-effect-gen-yield',
        'unnecessary-arrow-block',
      ].map((rule) => [`effecttsgo/${rule}`, 'error']),
    ),
    options: { typeAware: true, typeCheck: true },
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest'],
  },
})
