import { Option } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import type { Query } from 'effect/ui'
import type { Html } from 'effect/ui/html'
import { failureText } from '#client/commands'
import type { GetThread } from '#client/queries'
import { AppRoute } from '#routes'

export const Loading = <M>(h: Html.H<M>, label: string) =>
  h.div
    .attrs({ role: 'status', 'aria-label': label })
    .class('grid gap-8 py-6')
    .children(
      [0, 1, 2].map((row) =>
        h.div
          .key(`${row}`)
          .class('grid animate-pulse gap-3 motion-reduce:animate-none')
          .children(
            h.div.class('h-3 w-40 rounded-full bg-line'),
            h.div.class('h-5 w-3/4 rounded-full bg-line'),
            h.div.class('h-3 w-full rounded-full bg-line'),
          ),
      ),
    )

export const Empty = <M>(
  h: Html.H<M>,
  options: {
    readonly title: string
    readonly text: string
    readonly action?: { readonly label: string; readonly href: string }
  },
) =>
  h.div
    .class('grid justify-items-start gap-3 py-12')
    .children(
      h.h2.class('text-xl font-bold').children(options.title),
      h.p.class('max-w-prose text-muted').children(options.text),
      options.action &&
        h.a
          .attr('href', options.action.href)
          .class('button button-primary mt-2')
          .children(options.action.label),
    )

const isMissing = (error: { readonly _tag: string }) =>
  error._tag === 'CircleNotFound' || error._tag === 'ThreadNotFound'

/** Whether a page's query says that what the URL names isn't there for this viewer. */
export const isNotFound = <A, E extends { readonly _tag: string }>(
  result: AsyncResult.AsyncResult<A, E>,
) => AsyncResult.isFailure(result) && Option.exists(AsyncResult.error(result), isMissing)

/** Failures without an answer. They say nothing about what the viewer may read. */
const unanswered = {
  HttpApiClientError: true,
  PdsUnavailable: true,
} satisfies { readonly [Tag in Query.Error<typeof GetThread>['_tag']]?: true }
const isUnanswered = (error: { readonly _tag: string }) => error._tag in unanswered

type Failable<A, E extends { readonly _tag: string }> = AsyncResult.AsyncResult<A, E>

/** Tells a page about each answer to its query, and whether that was a refusal. */
export const onAnswer = <A, E extends { readonly _tag: string }, M>(
  result: Failable<A, E>,
  message: (answer: { readonly isRefused: boolean }) => M,
): M | undefined => {
  if (AsyncResult.isSuccess(result)) return message({ isRefused: false })
  return AsyncResult.isFailure(result) && !Option.exists(AsyncResult.error(result), isUnanswered)
    ? message({ isRefused: true })
    : undefined
}

/**
 * What a query lets a page show: its last answer, also while the server can't
 * be reached. A result remembers its last success through every failure after
 * it, a refusal included. So a page whose query can be refused has to pass
 * whether the last answer was, or what was taken away would come back as soon
 * as the connection drops.
 */
export const lastAnswer = <A, E extends { readonly _tag: string }>(
  result: Failable<A, E>,
  isRefused = false,
): Option.Option<A> =>
  AsyncResult.isSuccess(result) ||
  (!isRefused && Option.exists(AsyncResult.error(result), isUnanswered))
    ? AsyncResult.value(result)
    : Option.none()

/** A query's last answer, or why there is none. */
export const Answer = <M, A, E extends { readonly _tag: string }, V>(
  h: Html.H<M>,
  options: {
    readonly result: Failable<A, E>
    readonly isRefused?: boolean
    readonly loading: string
    readonly show: (value: A) => V
  },
) =>
  Option.match(lastAnswer(options.result, options.isRefused), {
    onSome: (value) => options.show(value),
    onNone: () =>
      AsyncResult.isFailure(options.result)
        ? Failure(h, options.result)
        : Loading(h, options.loading),
  })

/** Goes last on a page, so that nothing on it moves or starts over. */
export const OutdatedNote = <M>(
  h: Html.H<M>,
  ...results: ReadonlyArray<Failable<unknown, { readonly _tag: string }>>
) =>
  results.some((result) => AsyncResult.isFailure(result) && Option.isSome(lastAnswer(result))) &&
  h.p
    .key('outdated')
    .attr('role', 'status')
    .class(
      'fixed inset-x-4 bottom-4 z-30 mx-auto w-fit rounded-2xl border border-line bg-raised px-4 py-2 text-sm font-semibold shadow-xl',
    )
    .children("Couldn't refresh this page. It shows what was here before.")

/**
 * The same words whether something doesn't exist or is private. Saying which
 * would tell outsiders that a private circle is there.
 */
export const NotFound = <M>(h: Html.H<M>) =>
  Empty(h, {
    title: 'Nothing to see here',
    text: "This page doesn't exist, or you don't have access to it. If someone sent you the link, ask them, and check that you're signed in with the right account.",
    action: { label: 'Go to the home page', href: AppRoute.Home.href() },
  })

export const Failure = <M, A, E extends { readonly _tag: string }>(
  h: Html.H<M>,
  failure: AsyncResult.Failure<A, E>,
) =>
  isNotFound(failure)
    ? NotFound(h)
    : h.p
        .attr('role', 'alert')
        .class('py-12')
        .children(
          failureText(Option.getOrElse(AsyncResult.error(failure), () => ({ _tag: 'Defect' }))),
        )
