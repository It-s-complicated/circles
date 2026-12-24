import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { GetThread } from '#client/queries'
import { CommentTree } from '#components/CommentTree'
import { CircleMark } from '#components/marks'
import { ModerationButtons } from '#components/ModerationButtons'
import { preview } from '#components/preview'
import { ReplyForm } from '#components/ReplyForm'
import { Answer, isNotFound, lastAnswer, onAnswer, OutdatedNote } from '#components/states'
import { count, Prose } from '#components/text'
import { circleHref, SortLinks, ThreadTags, titleOf } from '#components/threads'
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
          Head.title(titleOf(thread)),
          ...(thread.isHidden
            ? []
            : preview({ title: titleOf(thread), about: thread.text?.slice(0, 200) ?? '' })),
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
      show: ({ circle, comments, thread }) => {
        const isClosed = thread.isHidden || (thread.isLocked && !circle.isOwner)
        return h.div(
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
                ThreadTags(h, thread),
              ),
            h.h1.class('page-title').children(titleOf(thread)),
            thread.text === null
              ? h.p.class('text-muted italic').children('Hidden by the circle’s owner')
              : h.div
                  .class('max-w-prose text-lg', thread.hiddenOpening !== null && 'text-muted')
                  .children(Prose(h, thread.text)),
            thread.hiddenOpening !== null &&
              h.div.class('flex flex-wrap items-center gap-3 text-sm').children(
                h.span.class('tag').children('Post hidden'),
                ModerationButtons(h, {
                  key: `moderate ${thread.hiddenOpening}`,
                  props: {
                    thread: route.params,
                    subject: thread.hiddenOpening,
                    label: 'the opening post',
                    actions: ['unhide'],
                  },
                }),
              ),
            !thread.isHidden &&
              VoteControl(h, {
                key: thread.uri,
                props: {
                  circle: { owner: circle.owner, key: circle.key },
                  subject: thread.uri,
                  label: titleOf(thread),
                  score: thread.score,
                  vote: thread.vote,
                  isSignedIn,
                },
              }),
            circle.isOwner &&
              ModerationButtons(h, {
                key: `moderate ${thread.uri}`,
                props: {
                  thread: route.params,
                  subject: thread.uri,
                  label: 'this thread',
                  actions: [
                    thread.isPinned ? 'unpin' : 'pin',
                    thread.isLocked ? 'unlock' : 'lock',
                    thread.isHidden ? 'unhide' : 'hide',
                  ],
                },
              }),
          ),
          (!thread.isHidden || circle.isOwner) &&
            h.section
              .attrs({ id: 'comments', 'aria-label': 'Comments' })
              .class('border-t border-line py-6')
              .children(
                h.div.class('flex flex-wrap items-center justify-between gap-3 pb-4').children(
                  h.h2
                    .class('text-lg font-bold')
                    .children(count(thread.comments, 'comment', 'comments')),
                  SortLinks(h, {
                    label: 'Order of the comments',
                    orders: ['top', 'new', 'old'],
                    current: route.search.sort,
                    // Following a link scrolls to the top, unless it names a place on the page.
                    href: (sort) =>
                      `${AppRoute.Thread.href({ params: route.params, search: { sort } })}#comments`,
                  }),
                ),
                thread.isLocked &&
                  h.p
                    .class('pb-4 text-muted')
                    .children(
                      circle.isOwner
                        ? 'This thread is locked. Only you can still write in it.'
                        : 'This thread is locked. You can read it, but not reply.',
                    ),
                isClosed
                  ? null
                  : isSignedIn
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
                    isClosed,
                    isOwner: circle.isOwner,
                  },
                }),
              ),
          OutdatedNote(h, h.queries.detail),
        )
      },
    })
  },
})

export const ThreadPage = ThreadPageNoDeps.pipe(
  Component.provide(GetThread.layer.pipe(Layer.provide(ApiClient.layer))),
)
