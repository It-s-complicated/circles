import { defineConfig } from 'vite-plus'

export default defineConfig({
  fmt: { singleQuote: true, semi: false },
  lint: {
    plugins: ['unicorn', 'typescript', 'oxc', 'vitest', 'import', 'promise', 'node'],
    categories: { correctness: 'error', suspicious: 'error' },
    rules: {
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'fc.assert'] }],
    },
    options: { typeAware: true, typeCheck: true },
    overrides: [
      // `node:test` waits for its tests by itself.
      { files: ['*.test.mjs'], rules: { 'typescript/no-floating-promises': 'off' } },
      // A trace holds unknown values: here it's always what `play` observed.
      { files: ['*.oracle.test.ts'], rules: { 'typescript/no-unsafe-type-assertion': 'off' } },
    ],
  },
  test: { include: ['*.test.ts'], hookTimeout: 60_000, testTimeout: 180_000 },
})
