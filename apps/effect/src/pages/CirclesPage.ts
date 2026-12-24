import { Layer, Schema } from 'effect'
import { Component, Head } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { ListCircles } from '#client/queries'
import { CircleMark } from '#components/marks'
import { Answer, Empty, OutdatedNote } from '#components/states'
import { count } from '#components/text'
import { circleHref } from '#components/threads'
import type { Circle } from '#domain/Circle'
import { AppRoute } from '#routes'

const CircleRow = <M>(h: Html.H<M>, circle: Circle) =>
  h.li
    .key(circle.uri)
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
              circle.isFollowing && h.span.class('tag').children('Following'),
            ),
          h.p.class('max-w-prose text-muted wrap-anywhere').children(circle.description),
          h.p
            .class('text-sm text-muted')
            .children(
              `${count(circle.followers, 'follower', 'followers')}, ${count(circle.threads, 'thread', 'threads')}`,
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
      Answer(h, {
        result: h.queries.circles,
        loading: 'Loading circles',
        show: (value) =>
          value.length === 0
            ? Empty(h, { title: 'No circles yet', text: 'The first one could be yours.' })
            : h.ul(value.map((circle) => CircleRow(h, circle))),
      }),
      OutdatedNote(h, h.queries.circles),
    ),
})

export const CirclesPage = CirclesPageNoDeps.pipe(
  Component.provide(ListCircles.layer.pipe(Layer.provide(ApiClient.layer))),
)
