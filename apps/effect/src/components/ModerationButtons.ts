import { Layer, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { failureText, Moderate } from '#client/commands'
import { Moderation, RecordUri, ThreadRef } from '#domain/Circle'

const ModerationMessage = UiSchema.TaggedEnum({
  ClickedAction: { action: Moderation },
  SucceededAction: {},
  FailedAction: { reason: Schema.String },
})

const names: Record<Moderation, string> = {
  hide: 'Hide',
  unhide: 'Restore',
  lock: 'Lock',
  unlock: 'Unlock',
  pin: 'Pin',
  unpin: 'Unpin',
}

/** What the circle's owner can do about a thread or comment. Every action can be taken back. */
const ModerationButtonsNoDeps = Html.component({
  name: 'ModerationButtons',
  props: Schema.Struct({
    thread: ThreadRef,
    subject: RecordUri,
    /** What the buttons are about, for screen readers. */
    label: Schema.String,
    actions: Schema.Array(Moderation),
  }),
  model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
  message: ModerationMessage,
}).make({
  init: () => ({ error: null }),
  update: {
    ClickedAction: ($, { action }) =>
      $.evolve({ error: null }).run(
        Moderate.make({
          params: $.props.thread,
          payload: { subject: $.props.subject, action },
        }).pipe(
          Command.match({
            onSuccess: () => ModerationMessage.SucceededAction(),
            onFailure: (error) => ModerationMessage.FailedAction({ reason: failureText(error) }),
          }),
        ),
      ),
    // The page loads itself again and says what is in effect.
    SucceededAction: ($) => $.model,
    FailedAction: ($, { reason }) => $.evolve({ error: reason }),
  },
  view: (h, { error }) => {
    const { actions, label } = h.props
    return h.div.class('flex flex-wrap items-center gap-3').children(
      actions.map((action) =>
        h.button
          .key(action)
          .attr('type', 'button')
          .disabled(h.isRunning(Moderate))
          .class('text-sm font-semibold text-muted hover:underline')
          .on('click', ModerationMessage.ClickedAction({ action }))
          .children(names[action], h.span.class('sr-only').children(` ${label}`)),
      ),
      error !== null && h.span.attr('role', 'alert').class('text-sm text-down').children(error),
    )
  },
})

export const ModerationButtons = ModerationButtonsNoDeps.pipe(
  Component.provide(Moderate.layer.pipe(Layer.provide(ApiClient.layer))),
)
