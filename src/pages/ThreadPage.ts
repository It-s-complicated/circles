import { Layer, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { GetThread } from '#client/queries'
import { CommentTree } from '#components/CommentTree'
import { CircleMark } from '#components/marks'
import { ReplyForm } from '#components/ReplyForm'
import { Failure, isNotFound, Loading } from '#components/states'
import { count, Prose, Time } from '#components/text'
import { circleHref } from '#components/threads'
import { VoteControl } from '#components/VoteControl'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const ThreadPageMessage = UiSchema.TaggedEnum({ FailedLoad: {} })

const ThreadPageNoDeps = Html.component({
  name: 'ThreadPage',
  props: Schema.Struct({ route: AppRoute.subset(['Thread']), isSignedIn: Schema.Boolean }),
  model: Schema.Struct({}),
  message: ThreadPageMessage,
  events: PageEvents,
  queries: {
    detail: {
      query: GetThread,
      dropPrevious: true,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => (isNotFound(result) ? ThreadPageMessage.FailedLoad() : undefined),
    },
  },
}).make({
  init: () => ({}),
  update: { FailedLoad: ($) => $.emit(PageEvents.Missed()) },
  head: ({ queries }) => [
    // Titles stay in the browser's history after signing out. A private thread
    // has the one of a page that doesn't exist.
    Head.title(
      AsyncResult.isSuccess(queries.detail) && !queries.detail.value.circle.isPrivate
        ? queries.detail.value.thread.title
        : 'Thread',
    ),
  ],
  subscriptions: ({ queries }) => [
    // A link to the comments has nowhere to go before they're here.
    AsyncResult.isInitial(queries.detail) && Router.unsettled,
  ],
  view: (h) => {
    const { isSignedIn, route } = h.props
    return AsyncResult.match(h.queries.detail, {
      onInitial: () => Loading(h, 'Loading the thread'),
      onFailure: (failure) => Failure(h, failure),
      onSuccess: ({ value: { circle, comments, thread } }) =>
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
                Time(h, thread.createdAt),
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
              h.h2
                .class('pb-4 text-lg font-bold')
                .children(count(comments.length, 'comment', 'comments')),
              isSignedIn
                ? ReplyForm(h, {
                    // A public thread can take over the address of a private one. Its
                    // form starts empty.
                    key: thread.uri,
                    props: {
                      thread: route.params,
                      isPrivate: circle.isPrivate,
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
                key: 'comments',
                props: {
                  thread: route.params,
                  isPrivate: circle.isPrivate,
                  comments,
                  isSignedIn,
                },
              }),
            ),
        ),
    })
  },
})

export const ThreadPage = ThreadPageNoDeps.pipe(
  Component.provide(GetThread.layer.pipe(Layer.provide(ApiClient.layer))),
)
