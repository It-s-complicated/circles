import { fileURLToPath } from 'node:url'
import solid from '@solidjs/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import solidStrict from 'eslint-plugin-solid/configs/v2-strict'
import { defineConfig } from 'vite-plus'

const generated = ['src/lexicons/**', 'drizzle/**', '*.d.ts', '.claude/**', 'lexicons/**']

export default defineConfig({
  staged: {
    '*': 'vp check --fix',
  },
  lint: {
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest', 'import', 'promise', 'node'],
    jsPlugins: ['eslint-plugin-solid'],
    settings: solidStrict.settings,
    rules: {
      ...solidStrict.rules,
      'import/no-unassigned-import': [
        'error',
        { allow: ['server-only', '**/*.css', '@fontsource-variable/*', '**/local-only.ts'] },
      ],
    },
    ignorePatterns: generated,
    categories: {
      correctness: 'error',
      suspicious: 'error',
    },
    options: { typeAware: true, typeCheck: true },
  },
  fmt: {
    ignorePatterns: generated,
    singleQuote: true,
    semi: false,
    experimentalTailwindcss: {
      stylesheet: './src/style.css',
      attributes: ['class'],
    },
  },
  plugins: [
    solid({
      ssr: true,
      start: {
        // Waits for every access decision before the first byte, so that a circle the
        // viewer can't read is a real 404. See docs/architecture.md.
        renderMode: 'async',
        nodeServer: true,
      },
      diagnostics: true,
      // Also compile the `?pick=` route modules emitted by fileRoutes.
      extensions: ['.jsx', '.tsx'],
    }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // Vite's defaults, and the PDS's accounts and keys.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**'] },
    // Set by `dev-https`, which shares the dev server with other devices.
    allowedHosts: process.env.DEV_HTTPS_HOST ? [process.env.DEV_HTTPS_HOST] : [],
    watch: { ignored: ['**/data/**'] },
  },
  build: {
    target: 'esnext',
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'server',
          include: ['src/**/*.test.ts', 'network/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'client',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
        },
      },
    ],
  },
})
