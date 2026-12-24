import { Layer, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, Router } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { GetFeed } from '#client/queries'
import { Empty, OutdatedNote } from '#components/states'
import { SortLinks, Threads } from '#components/threads'
import { AppRoute } from '#routes'

const FeedRoute = AppRoute.subset(['Home', 'Public'])

/** Home, with the threads of the circles the viewer follows, and Public, with those of every public one. */
const FeedPageNoDeps = Html.component({
  name: 'FeedPage',
  props: Schema.Struct({
    route: FeedRoute,
    isSignedIn: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    feed: {
      query: GetFeed,
      dropPrevious: true,
      args: ({ props }) => ({
        query: {
          ...props.route.search,
          scope: props.route._tag === 'Home' ? ('followed' as const) : ('public' as const),
        },
      }),
    },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: ({ props }) => [Head.title(props.route._tag === 'Home' ? 'Home' : 'Public')],
  subscriptions: ({ queries }) => [
    // Going back restores the scroll position once there is something to scroll.
    AsyncResult.isInitial(queries.feed) && Router.unsettled,
  ],
  view: (h) => {
    const { isSignedIn, route } = h.props
    const isHome = route._tag === 'Home'
    const href = (search: Partial<typeof route.search>) =>
      AppRoute[route._tag].href({ search: { ...route.search, ...search } })
    return h.div(
      h.header.class('page-header').children(
        h.div(
          h.h1.class('page-title').children(isHome ? 'Home' : 'Public'),
          h.p
            .class('text-muted')
            .children(isHome ? 'From the circles you follow' : 'From every public circle'),
        ),
        SortLinks(h, {
          orders: ['new', 'top'],
          current: route.search.sort,
          href: (sort) => href({ sort, page: 1 }),
        }),
      ),
      Threads(h, {
        result: h.queries.feed,
        isSignedIn,
        showCircle: true,
        page: route.search.page,
        pageHref: (page) => href({ page }),
        empty: () =>
          isHome
            ? Empty(h, {
                title: 'Your home page is waiting for its first circle',
                text: 'Follow a circle and its threads show up here. You can also start your own.',
                action: { label: 'Find a circle', href: AppRoute.Circles.href() },
              })
            : Empty(h, {
                title: 'No threads yet',
                text: 'Nobody has written in a public circle so far.',
              }),
      }),
      OutdatedNote(h, h.queries.feed),
    )
  },
})

export const FeedPage = FeedPageNoDeps.pipe(
  Component.provide(GetFeed.layer.pipe(Layer.provide(ApiClient.layer))),
)
