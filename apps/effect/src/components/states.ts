import { Option } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import type { Html } from 'effect/ui/html'
import { failureText } from '#client/commands'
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
