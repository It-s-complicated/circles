import { Layer, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { ListCircles } from '#client/queries'
import { CircleMark } from '#components/marks'
import { Empty, Failure, Loading } from '#components/states'
import { count } from '#components/text'
import { circleHref } from '#components/threads'
import type { Circle } from '#domain/Circle'
import { AppRoute } from '#routes'

const CircleRow = <M>(h: Html.H<M>, circle: Circle) =>
  h.li
    .key(`${circle.owner}/${circle.key}`)
    .class('relative flex gap-4 border-t border-line py-5')
    .children(
      CircleMark(h, circle, 'large'),
      h.div
        .class('grid min-w-0 gap-1')
        .children(
          h.h2
            .class('flex flex-wrap items-center gap-2 text-lg font-bold')
            .children(
              h.a
                .attr('href', circleHref(circle))
                .class('wrap-anywhere after:absolute after:inset-0 hover:underline')
                .children(circle.name),
              circle.isPrivate && h.span.class('tag').children('Private'),
              circle.isJoined && h.span.class('tag').children('Joined'),
            ),
          h.p.class('max-w-prose text-muted wrap-anywhere').children(circle.description),
          h.p
            .class('text-sm text-muted')
            .children(
              `${count(circle.members, 'person', 'people')} joined, ${count(circle.threads, 'thread', 'threads')}`,
            ),
        ),
    )

const CirclesPageNoDeps = Html.component({
  name: 'CirclesPage',
  props: Schema.Struct({ isSignedIn: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { circles: { query: ListCircles, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Circles')],
  view: (h) =>
    h.div(
      h.header
        .class('page-header')
        .children(
          h.div(
            h.h1.class('page-title').children('Circles'),
            h.p.class('text-muted').children('An open ring is public. A closed one is private.'),
          ),
          h.props.isSignedIn &&
            h.a.attr('href', AppRoute.NewCircle.href()).class('button').children('Start a circle'),
        ),
      AsyncResult.match(h.queries.circles, {
        onInitial: () => Loading(h, 'Loading circles'),
        onFailure: (failure) => Failure(h, failure),
        onSuccess: ({ value }) =>
          value.length === 0
            ? Empty(h, { title: 'No circles yet', text: 'The first one could be yours.' })
            : h.ul(value.map((circle) => CircleRow(h, circle))),
      }),
    ),
})

export const CirclesPage = CirclesPageNoDeps.pipe(
  Component.provide(ListCircles.layer.pipe(Layer.provide(ApiClient.layer))),
)
