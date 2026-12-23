import { Layer, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { failureText, Vote } from '#client/commands'
import { CircleRef, RecordUri, VoteDirection } from '#domain/Circle'
import { AppRoute } from '#routes'
import { Icon } from './marks.ts'

export const VoteMessage = UiSchema.TaggedEnum({
  ClickedVote: { direction: VoteDirection },
  /** The server knows better: a refetch, or a vote from another tab. */
  ReceivedVote: { vote: Schema.NullOr(VoteDirection) },
  SucceededVote: { vote: Schema.NullOr(VoteDirection) },
  FailedVote: { reason: Schema.String },
})

const worth = (vote: VoteDirection | null) => (vote === null ? 0 : vote === 'up' ? 1 : -1)

/** Up, the score, down. The own vote shows at once and is taken back if it fails. */
const VoteControlNoDeps = Html.component({
  name: 'VoteControl',
  props: Schema.Struct({
    circle: CircleRef,
    subject: RecordUri,
    /** What is voted on, for screen readers. */
    label: Schema.String,
    score: Schema.Int,
    vote: Schema.NullOr(VoteDirection),
    isSignedIn: Schema.Boolean,
  }),
  model: Schema.Struct({
    vote: Schema.NullOr(VoteDirection),
    /** The last vote the server took. Lists aren't refetched, so the props can be older. */
    saved: Schema.NullOr(VoteDirection),
    /** Votes on their way. The buttons show the newest until all of them are back. */
    pending: Schema.Int,
    error: Schema.NullOr(Schema.String),
  }),
  message: VoteMessage,
}).make({
  init: ($) => ({
    vote: $.props.vote,
    saved: $.props.vote,
    pending: 0,
    error: null,
  }),
  onPropsChange: (props, previous) =>
    props.vote === previous.vote ? undefined : VoteMessage.ReceivedVote({ vote: props.vote }),
  update: {
    ClickedVote: ($, { direction }) => {
      const vote = $.model.vote === direction ? null : direction
      return $.evolve({ vote, pending: (count) => count + 1, error: null }).run(
        Vote.make({
          params: $.props.circle,
          payload: { subject: $.props.subject, direction: vote },
        }).pipe(
          Command.match({
            onSuccess: () => VoteMessage.SucceededVote({ vote }),
            onFailure: (error) => VoteMessage.FailedVote({ reason: failureText(error) }),
          }),
        ),
      )
    },
    // A vote on its way stays on screen. Its own answer comes later than this one.
    ReceivedVote: ($, { vote }) =>
      $.evolve({ saved: vote, ...($.model.pending === 0 && { vote }) }),
    SucceededVote: ($, { vote }) => {
      const pending = $.model.pending - 1
      return $.evolve({ saved: vote, pending, ...(pending === 0 && { vote }) })
    },
    FailedVote: ($, { reason }) => {
      const pending = $.model.pending - 1
      return pending === 0
        ? $.evolve({ vote: $.model.saved, pending, error: reason })
        : $.evolve({ pending })
    },
  },
  view: (h, { error, vote }) => {
    const { isSignedIn, label } = h.props
    const button = (direction: VoteDirection, action: string) => {
      const name = `${action}: ${label}`
      const look = direction === 'up' ? 'vote vote-up' : 'vote vote-down'
      return isSignedIn
        ? h.button
            .attrs({
              type: 'button',
              'aria-label': name,
              'aria-pressed': vote === direction ? 'true' : 'false',
            })
            .class(look)
            .on('click', VoteMessage.ClickedVote({ direction }))
            .children(Icon(h, direction))
        : h.a
            .attrs({ href: AppRoute.SignIn.href(), 'aria-label': `Sign in to vote. ${name}` })
            .class(look)
            .children(Icon(h, direction))
    }
    const score = h.props.score - worth(h.props.vote) + worth(vote)
    return h.div.class('flex flex-wrap items-center gap-2').children(
      h.div.class('inline-flex items-center rounded-full bg-well').children(
        button('up', 'Vote up'),
        h.span
          .attr('aria-live', 'polite')
          .class('min-w-6 text-center text-sm font-bold tabular-nums')
          .children(
            `${score}`,
            h.span.class('sr-only').children(score === 1 ? ' point' : ' points'),
          ),
        button('down', 'Vote down'),
      ),
      error !== null && h.span.attr('role', 'alert').class('text-sm text-down').children(error),
    )
  },
})

export const VoteControl = VoteControlNoDeps.pipe(
  Component.provide(Vote.layer.pipe(Layer.provide(ApiClient.layer))),
)
