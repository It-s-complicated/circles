import { strict } from '@effect/tsgo/oxlint-presets'
import tailwindcss from '@tailwindcss/vite'
import { plugin as effectUi } from 'effect/ui/html/HtmlServerVite'
import { defineConfig } from 'vite-plus'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 3200,
    strictPort: true,
    watch: { ignored: ['**/.data/**'] },
  },
  build: { outDir: 'dist/client' },
  plugins: [
    effectUi({ entry: '/src/entry.server.ts', serverOutDir: 'dist/server' }),
    tailwindcss(),
  ],
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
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
    options: { typeAware: true, typeCheck: true },
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest'],
  },
})
