import { fileURLToPath } from 'node:url'
import solid from '@solidjs/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import solidStrict from 'eslint-plugin-solid/configs/v2-strict'
import { fileRoutes } from 'filesystem-routing/vite'
import { marked } from 'marked'
import { defineConfig } from 'vite-plus'

const generated = ['src/lexicons/**', 'drizzle/**', '*.d.ts', '.claude/**', 'lexicons/**']

/** Where the index is without `pnpm dev`, and the networks from before this repo's shared one. */
const dataDir = fileURLToPath(new URL('./data', import.meta.url))

export default defineConfig({
  // Lets src/pages.test.ts run a second dev server.
  ...(process.env.VITE_CACHE_DIR && { cacheDir: process.env.VITE_CACHE_DIR }),
  staged: {
    '*': 'vp check --fix',
  },
  lint: {
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest', 'import', 'promise', 'node'],
    jsPlugins: ['eslint-plugin-solid'],
    settings: solidStrict.settings,
    rules: {
      ...solidStrict.rules,
      // The router's submission hooks, which the rule doesn't know.
      'solid/reactivity': ['error', { customReactiveFunctions: ['onSubmit', 'onSettled'] }],
      'import/no-unassigned-import': [
        'error',
        {
          allow: [
            'server-only',
            '@testing-library/jest-dom/vitest',
            '**/*.css',
            '@fontsource-variable/*',
          ],
        },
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
        middleware: './src/middleware.ts',
        nodeServer: true,
      },
      serverFunctions: { serverSetup: './src/server-config.ts' },
      diagnostics: true,
      // Also compile the `?pick=` route modules emitted by fileRoutes.
      extensions: ['.jsx', '.tsx'],
    }),
    {
      // Only for our own files in `docs`: nothing in them gets escaped.
      name: 'markdown',
      transform: (source, id) =>
        id.endsWith('.md')
          ? { code: `export default ${JSON.stringify(marked.parse(source))}`, map: null }
          : undefined,
    },
    fileRoutes({ httpMethods: true, types: 'file-routes.d.ts' }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // Vite's defaults, and that data.
    fs: {
      // Restrict Vite to this app and workspace dependencies, excluding the local network's keys.
      allow: ['.', '../../docs', '../../node_modules', '../../packages/network/src/world.ts'],
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', `${dataDir}/**`],
    },
    // Set by `dev-https`, which shares the dev server with other devices.
    allowedHosts: process.env.DEV_HTTPS_HOST ? [process.env.DEV_HTTPS_HOST] : [],
    watch: { ignored: [`${dataDir}/**`] },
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
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'client',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
        },
      },
    ],
  },
})
