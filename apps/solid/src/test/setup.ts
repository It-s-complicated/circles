import '@testing-library/jest-dom/vitest'
import { captureArtifact, expectNoDiagnostics } from '@solidjs/diagnostics'
import { aroundEach } from 'vite-plus/test'

// The router creates its memos for `params` and `query` on first use. We never call
// `runWithOwner`, the only way to cause this one.
const FROM_ROUTER = 'RUN_WITH_ANCESTOR_OWNER'

const { warn } = console
console.warn = (...args: unknown[]) => {
  const isFromRouter =
    String(args[0]).startsWith(`[${FROM_ROUTER}]`) && new Error().stack?.includes('@solidjs/router')
  if (!isFromRouter) warn(...args)
}

// The router scrolls after a navigation. jsdom has no layout, and says so each time.
window.scrollTo = () => {}

// A Solid diagnostic during a component test fails it.
aroundEach(async (runTest) => {
  const { artifact } = await captureArtifact(runTest, { attribution: false })
  expectNoDiagnostics(artifact, { allow: [FROM_ROUTER] })
})
