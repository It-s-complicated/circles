import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { GetThread } from '#client/queries'
import { CommentTree } from '#components/CommentTree'
import { CircleMark } from '#components/marks'
import { preview } from '#components/preview'
import { ReplyForm } from '#components/ReplyForm'
import { Answer, isNotFound, lastAnswer, onAnswer, OutdatedNote } from '#components/states'
import { count, Prose } from '#components/text'
import { circleHref, SortLinks } from '#components/threads'
import { TimeAgo } from '#components/TimeAgo'
import { VoteControl } from '#components/VoteControl'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const ThreadPageMessage = UiSchema.TaggedEnum({ Answered: { isRefused: Schema.Boolean } })

const ThreadPageNoDeps = Html.component({
  name: 'ThreadPage',
  props: Schema.Struct({ route: AppRoute.subset(['Thread']), isSignedIn: Schema.Boolean }),
  model: Schema.Struct({ isRefused: Schema.Boolean }),
  message: ThreadPageMessage,
  events: PageEvents,
  queries: {
    detail: {
      query: GetThread,
      dropPrevious: true,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => onAnswer(result, ThreadPageMessage.Answered),
    },
  },
}).make({
  init: () => ({ isRefused: false }),
  update: {
    Answered: ($, { isRefused }) =>
      isNotFound($.queries.detail)
        ? $.evolve({ isRefused }).emit(PageEvents.Missed())
        : $.evolve({ isRefused }),
  },
  // Titles stay in the browser's history after signing out. A private thread
  // has the one of a page that doesn't exist.
  head: ({ model, queries }) =>
    lastAnswer(queries.detail, model.isRefused).pipe(
      Option.filter(({ circle }) => !circle.isPrivate),
      Option.match({
        onNone: () => [Head.title('Thread')],
        onSome: ({ thread }) => [
          Head.title(thread.title),
          ...preview({ title: thread.title, about: thread.text.slice(0, 200) }),
        ],
      }),
    ),
  subscriptions: ({ queries }) => [
    // A link to the comments has nowhere to go before they're here.
    AsyncResult.isInitial(queries.detail) && Router.unsettled,
  ],
  view: (h, { isRefused }) => {
    const { isSignedIn, route } = h.props
    return Answer(h, {
      result: h.queries.detail,
      isRefused,
      loading: 'Loading the thread',
      show: ({ circle, comments, thread }) =>
        h.div(
          h.article.class('grid gap-4 py-6').children(
            h.div
              .class('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted')
              .children(
                CircleMark(h, circle),
                h.a
                  .attr('href', circleHref(circle))
                  .class('font-semibold text-ink hover:underline')
                  .children(circle.name),
                circle.isPrivate && h.span.class('tag').children('Private'),
                h.span(thread.author.name),
                TimeAgo(h, { key: 'time', props: { date: thread.createdAt } }),
              ),
            h.h1.class('page-title').children(thread.title),
            h.div.class('max-w-prose text-lg').children(Prose(h, thread.text)),
            VoteControl(h, {
              key: thread.uri,
              props: {
                circle: { owner: circle.owner, key: circle.key },
                subject: thread.uri,
                label: thread.title,
                score: thread.score,
                vote: thread.vote,
                isSignedIn,
              },
            }),
          ),
          h.section
            .attrs({ id: 'comments', 'aria-label': 'Comments' })
            .class('border-t border-line py-6')
            .children(
              h.div.class('flex flex-wrap items-center justify-between gap-3 pb-4').children(
                h.h2
                  .class('text-lg font-bold')
                  .children(count(comments.length, 'comment', 'comments')),
                SortLinks(h, {
                  label: 'Order of the comments',
                  orders: ['top', 'new', 'old'],
                  current: route.search.sort,
                  // Following a link scrolls to the top, unless it names a place on the page.
                  href: (sort) =>
                    `${AppRoute.Thread.href({ params: route.params, search: { sort } })}#comments`,
                }),
              ),
              isSignedIn
                ? ReplyForm(h, {
                    // A public thread can take over the address of a private one. Its
                    // form starts empty.
                    key: thread.uri,
                    props: {
                      thread: route.params,
                      uri: thread.uri,
                      replyTo: null,
                      label: 'Add a comment',
                    },
                    onEmit: { Closed: () => undefined },
                  })
                : h.p(
                    h.a.attr('href', AppRoute.SignIn.href()).class('link').children('Sign in'),
                    ' to join the conversation.',
                  ),
              CommentTree(h, {
                // Another thread at this address starts with every branch open.
                key: `comments ${thread.uri}`,
                props: {
                  sort: route.search.sort,
                  thread: route.params,
                  uri: thread.uri,
                  comments,
                  isSignedIn,
                },
              }),
            ),
          OutdatedNote(h, h.queries.detail),
        ),
    })
  },
})

export const ThreadPage = ThreadPageNoDeps.pipe(
  Component.provide(GetThread.layer.pipe(Layer.provide(ApiClient.layer))),
)
