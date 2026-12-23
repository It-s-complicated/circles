import '@testing-library/jest-dom/vitest'
import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics'
import { aroundEach } from 'vite-plus/test'

// A Solid diagnostic during a component test fails it.
aroundEach(async (runTest) => {
  const { artifact } = await captureArtifact(runTest, { attribution: false })
  expectNoDiagnostics(artifact, {
    // The router creates its memos for `params` and `query` on first use. We never call
    // `runWithOwner`, the only way to cause this one.
    allow: ['RUN_WITH_ANCESTOR_OWNER'],
  })
})
