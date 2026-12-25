import { defineConfig } from 'vite-plus'

const generated = ['src/lexicons/**']

export default defineConfig({
  fmt: { ignorePatterns: generated, singleQuote: true, semi: false },
  lint: {
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest', 'import', 'promise', 'node'],
    ignorePatterns: generated,
    categories: { correctness: 'error', suspicious: 'error' },
    rules: {
      'import/no-unassigned-import': [
        'error',
        { allow: ['**/local-only.ts', '**/no-web-storage.ts'] },
      ],
    },
    options: { typeAware: true, typeCheck: true },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
})
