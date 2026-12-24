import type { AsyncResult as Result } from 'effect/reactivity'
import type { Html } from 'effect/ui/html'
import type { Sort, Thread, ThreadPage } from '#domain/Circle'
import { AppRoute } from '#routes'
import { CircleMark } from './marks.ts'
import { Answer, type Loading } from './states.ts'
import { count } from './text.ts'
import { TimeAgo } from './TimeAgo.ts'
import { VoteControl } from './VoteControl.ts'

export const circleHref = (circle: { readonly owner: string; readonly key: string }) =>
  AppRoute.Circle.href({ params: circle as Thread['circle'] })

export const threadHref = ({ author, circle, rkey }: Thread) =>
  AppRoute.Thread.href({
    params: { owner: circle.owner, key: circle.key, author: author.name, rkey },
  })

/** Other apps can write threads without a title. */
export const titleOf = ({ isHidden, title }: Thread) =>
  title || (isHidden ? 'Hidden thread' : 'Untitled thread')

/** What the circle's owner decided about a thread. */
export const ThreadTags = <M>(h: Html.H<M>, { isHidden, isLocked, isPinned }: Thread) => [
  isPinned && h.span.key('pinned').class('tag').children('Pinned'),
  isLocked && h.span.key('locked').class('tag').children('Locked'),
  isHidden && h.span.key('hidden').class('tag').children('Hidden'),
]

const ThreadRow = <M>(h: Html.H<M>, thread: Thread, isSignedIn: boolean, showCircle: boolean) =>
  h.li
    .key(thread.uri)
    .class('relative grid gap-2 border-t border-line py-5')
    .children(
      h.div
        .class('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted')
        .children(
          showCircle && [
            CircleMark(h, thread.circle),
            h.a
              .attr('href', circleHref(thread.circle))
              .class('relative z-10 font-semibold text-ink hover:underline')
              .children(thread.circle.name),
            thread.circle.isPrivate && h.span.class('tag').children('Private'),
          ],
          h.span(thread.author.name),
          TimeAgo(h, { key: `time ${thread.uri}`, props: { date: thread.createdAt } }),
          ThreadTags(h, thread),
        ),
      h.h2.class('text-lg leading-snug font-bold text-balance wrap-anywhere').children(
        // The whole row opens the thread. Other controls sit above this link.
        h.a
          .attr('href', threadHref(thread))
          .class('after:absolute after:inset-0 hover:underline')
          .children(titleOf(thread)),
      ),
      h.p.class('line-clamp-2 max-w-prose text-muted wrap-anywhere').children(thread.text ?? ''),
      h.div.class('relative z-10 flex w-fit items-center gap-4').children(
        !thread.isHidden &&
          VoteControl(h, {
            key: thread.uri,
            props: {
              circle: { owner: thread.circle.owner, key: thread.circle.key },
              subject: thread.uri,
              label: titleOf(thread),
              score: thread.score,
              vote: thread.vote,
              isSignedIn,
            },
          }),
        h.a
          .attr('href', `${threadHref(thread)}#comments`)
          .class('text-sm font-semibold text-muted hover:underline')
          .children(count(thread.comments, 'comment', 'comments')),
      ),
    )

const sortNames = { new: 'New', top: 'Top', old: 'Old' } as const

/** The possible orders as links, so they work before any script and can be shared. */
export const SortLinks = <M, S extends keyof typeof sortNames = Sort>(
  h: Html.H<M>,
  options: {
    readonly orders: ReadonlyArray<S>
    readonly current: S
    readonly href: (sort: S) => string
    readonly label?: string
  },
) =>
  h.nav
    .attr('aria-label', options.label ?? 'Order')
    .class('flex gap-1')
    .children(
      options.orders.map((sort) =>
        h.a
          .key(sort)
          .attrs({
            href: options.href(sort),
            'aria-current': sort === options.current ? 'true' : undefined,
          })
          .class('pill')
          .children(sortNames[sort]),
      ),
    )

/** A page of threads in whatever state its query is. */
export const Threads = <M, E extends { readonly _tag: string }>(
  h: Html.H<M>,
  options: {
    readonly result: Result.AsyncResult<ThreadPage, E>
    readonly isRefused?: boolean
    readonly isSignedIn: boolean
    readonly showCircle: boolean
    readonly page: number
    readonly pageHref: (page: number) => string
    readonly empty: () => ReturnType<typeof Loading<M>>
  },
) =>
  Answer(h, {
    result: options.result,
    isRefused: options.isRefused ?? false,
    loading: 'Loading threads',
    show: ({ hasMore, threads }) =>
      threads.length === 0 && options.page === 1
        ? options.empty()
        : h.div(
            threads.length === 0 &&
              h.p.class('py-12 text-muted').children('There are no more threads.'),
            h.ul(
              threads.map((thread) => ThreadRow(h, thread, options.isSignedIn, options.showCircle)),
            ),
            (hasMore || options.page > 1) &&
              h.nav
                .attr('aria-label', 'Pages')
                .class('flex justify-between border-t border-line py-6')
                .children(
                  options.page > 1
                    ? h.a
                        .attr('href', options.pageHref(options.page - 1))
                        .class('button')
                        .children('Previous page')
                    : h.span(),
                  hasMore &&
                    h.a
                      .attr('href', options.pageHref(options.page + 1))
                      .class('button')
                      .children('Next page'),
                ),
          ),
  })
