import { vi } from '@effect/vitest'
import { Effect } from 'effect'

/** What was printed so far, inside of `printedBy`. */
export const printedSoFar = () => vi.mocked(console.log).mock.calls.flat().map(String).join('\n')

/** What the server prints while `effect` runs. */
export const printedBy = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => vi.spyOn(console, 'log').mockImplementation(() => {})),
    () => effect.pipe(Effect.map(printedSoFar)),
    (log) => Effect.sync(() => log.mockRestore()),
  )
