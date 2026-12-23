import { Effect, Queue, Stream } from 'effect'
import { Command, Subscription } from 'effect/ui'

/**
 * Tells the other tabs which account this one shows, and reports what they
 * show. Tabs share one session, so one that shows another account is out of
 * date, along with anything private on it.
 */
export const watchAccount = <M>(account: string, onAccount: (account: string) => M) =>
  Subscription.make('account', account, (account) =>
    Stream.callback<M>(
      Effect.fnUntraced(function* (queue) {
        const channel = yield* Effect.acquireRelease(
          Effect.sync(() => new BroadcastChannel('account')),
          (channel) => Effect.sync(() => channel.close()),
        )
        channel.addEventListener('message', ({ data }) => {
          Queue.offerUnsafe(queue, onAccount(String(data)))
        })
        channel.postMessage(account)
        yield* Queue.offer(queue, onAccount(account))
      }),
    ),
  )

/** A full page load, so nothing of the previous account stays in memory. */
export const Reload = Command.make('Reload', {}, () => Effect.sync(() => location.reload()))
