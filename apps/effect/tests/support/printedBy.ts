import { vi } from '@effect/vitest'
import { Effect } from 'effect'

/** What the server prints while `effect` runs. */
export const printedBy = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => vi.spyOn(console, 'log').mockImplementation(() => {})),
    (log) => effect.pipe(Effect.map(() => log.mock.calls.flat().map(String).join('\n'))),
    (log) => Effect.sync(() => log.mockRestore()),
  )
