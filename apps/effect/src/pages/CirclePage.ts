import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { failureText, FollowCircle, UnfollowCircle } from '#client/commands'
import { GetCircle, GetCircleThreads } from '#client/queries'
import { CircleMark } from '#components/marks'
import { preview } from '#components/preview'
import { Answer, Empty, isNotFound, lastAnswer, onAnswer, OutdatedNote } from '#components/states'
import { count } from '#components/text'
import { SortLinks, Threads } from '#components/threads'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const CirclePageMessage = UiSchema.TaggedEnum({
  Answered: { isRefused: Schema.Boolean },
  AnsweredThreads: { isRefused: Schema.Boolean },
  ClickedFollow: { circle: Schema.String },
  ClickedUnfollow: { circle: Schema.String },
  ChangedFollowing: {},
  FailedFollowing: { reason: Schema.String },
})

const CirclePageDef = Html.component({
  name: 'CirclePage',
  props: Schema.Struct({ route: AppRoute.subset(['Circle']), isSignedIn: Schema.Boolean }),
  model: Schema.Struct({
    error: Schema.NullOr(Schema.String),
    isRefused: Schema.Boolean,
    areThreadsRefused: Schema.Boolean,
  }),
  message: CirclePageMessage,
  events: PageEvents,
  queries: {
    circle: {
      query: GetCircle,
      dropPrevious: true,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => onAnswer(result, CirclePageMessage.Answered),
    },
    threads: {
      query: GetCircleThreads,
      dropPrevious: true,
      args: ({ props }) => ({ params: props.route.params, query: props.route.search }),
      onChange: (result) => onAnswer(result, CirclePageMessage.AnsweredThreads),
    },
  },
})

const onFollowing = Command.match({
  onSuccess: () => CirclePageMessage.ChangedFollowing(),
  onFailure: (error: { readonly _tag: string }) =>
    CirclePageMessage.FailedFollowing({ reason: failureText(error) }),
})

const CirclePageNoDeps = CirclePageDef.make({
  init: () => ({ error: null, isRefused: false, areThreadsRefused: false }),
  update: {
    Answered: ($, { isRefused }) =>
      isNotFound($.queries.circle)
        ? $.evolve({ isRefused }).emit(PageEvents.Missed())
        : $.evolve({ isRefused }),
    AnsweredThreads: ($, { isRefused }) => $.evolve({ areThreadsRefused: isRefused }),
    ClickedFollow: ($, query) =>
      $.evolve({ error: null }).run(
        FollowCircle.make({ params: $.props.route.params, query }).pipe(onFollowing),
      ),
    ClickedUnfollow: ($, query) =>
      $.evolve({ error: null }).run(
        UnfollowCircle.make({ params: $.props.route.params, query }).pipe(onFollowing),
      ),
    ChangedFollowing: ($) => $.model,
    FailedFollowing: ($, { reason }) => $.evolve({ error: reason }),
  },
  // Titles stay in the browser's history after signing out. A private circle
  // has the one of a page that doesn't exist.
  head: ({ model, queries }) =>
    lastAnswer(queries.circle, model.isRefused).pipe(
      Option.filter(({ isPrivate }) => !isPrivate),
      Option.match({
        onNone: () => [Head.title('Circle')],
        onSome: ({ description, name }) => [
          Head.title(name),
          ...preview({ title: name, about: description }),
        ],
      }),
    ),
  subscriptions: ({ queries }) => [
    // Going back restores the scroll position once there is something to scroll.
    (AsyncResult.isInitial(queries.circle) || AsyncResult.isInitial(queries.threads)) &&
      Router.unsettled,
  ],
  view: (h, { areThreadsRefused, error, isRefused }) => {
    const { isSignedIn, route } = h.props
    const href = (search: Partial<typeof route.search>) =>
      AppRoute.Circle.href({ params: route.params, search: { ...route.search, ...search } })
    const newThread = AppRoute.NewThread.href({ params: route.params })
    const isBusy = h.isRunning(FollowCircle) || h.isRunning(UnfollowCircle)

    return Answer(h, {
      result: h.queries.circle,
      isRefused,
      loading: 'Loading the circle',
      show: (circle) =>
        h.div(
          h.header.class('grid gap-4 py-6').children(
            h.div
              .class('flex gap-4')
              .children(
                CircleMark(h, circle, 'large'),
                h.div
                  .class('grid min-w-0 gap-1')
                  .children(
                    h.h1.class('page-title').children(circle.name),
                    h.p
                      .class('flex flex-wrap items-center gap-2 text-sm text-muted')
                      .children(
                        h.span.class('tag').children(circle.isPrivate ? 'Private' : 'Public'),
                        `${count(circle.followers, 'follower', 'followers')}, run by ${circle.owner}`,
                      ),
                  ),
              ),
            circle.description !== '' &&
              h.p.class('max-w-prose wrap-anywhere').children(circle.description),
            circle.isPrivate &&
              h.p
                .class('max-w-prose text-sm text-muted')
                .children(
                  circle.isOwner
                    ? 'Only people you add can see this circle or find out that it exists.'
                    : 'Only its members can see this circle. Follow it to have its threads on your home page. Unfollowing keeps your access, and only its owner can remove you.',
                ),
            isSignedIn &&
              h.div.class('flex flex-wrap items-center gap-2').children(
                h.a.attr('href', newThread).class('button button-primary').children('New thread'),
                h.button
                  .attr('type', 'button')
                  .disabled(isBusy)
                  .class('button')
                  .on(
                    'click',
                    circle.isFollowing
                      ? CirclePageMessage.ClickedUnfollow({ circle: circle.uri })
                      : CirclePageMessage.ClickedFollow({ circle: circle.uri }),
                  )
                  .children(circle.isFollowing ? 'Unfollow' : 'Follow'),
                circle.isPrivate &&
                  circle.isOwner &&
                  h.a
                    .attr('href', AppRoute.Members.href({ params: route.params }))
                    .class('button')
                    .children('Members'),
                error !== null &&
                  h.p.attr('role', 'alert').class('text-sm text-down').children(error),
              ),
            !isSignedIn &&
              h.p(
                h.a.attr('href', AppRoute.SignIn.href()).class('link').children('Sign in'),
                ' to follow, vote and write.',
              ),
          ),
          h.div.class('flex items-center justify-between pb-4').children(
            h.h2.class('font-bold').children('Threads'),
            SortLinks(h, {
              orders: ['new', 'top'],
              current: route.search.sort,
              href: (sort) => href({ sort, page: 1 }),
            }),
          ),
          Threads(h, {
            result: h.queries.threads,
            isRefused: areThreadsRefused,
            isSignedIn,
            showCircle: false,
            page: route.search.page,
            pageHref: (page) => href({ page }),
            empty: () =>
              Empty(h, {
                title: 'Nothing here yet',
                text: 'Every circle starts with someone writing first.',
                ...(isSignedIn && { action: { label: 'Start the first thread', href: newThread } }),
              }),
          }),
          OutdatedNote(h, h.queries.circle, h.queries.threads),
        ),
    })
  },
})

export const CirclePage = CirclePageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetCircle.layer,
      GetCircleThreads.layer,
      FollowCircle.layer,
      UnfollowCircle.layer,
    ).pipe(Layer.provide(ApiClient.layer)),
  ),
)
