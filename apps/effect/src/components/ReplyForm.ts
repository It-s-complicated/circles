import { Layer, Option, Schema } from 'effect'
import { Command, Component, UiSchema, Validation } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { AddComment, failureText } from '#client/commands'
import { RecordUri, ThreadRef } from '#domain/Circle'
import { limits } from '#domain/limits'
import { atMost, TextArea } from './fields.ts'

const CommentValidation = Validation.make({
  text: {
    required: 'Write something first',
    rules: [atMost(limits.comment)],
  },
})

const ReplyMessage = UiSchema.TaggedEnum({
  UpdatedText: { text: Schema.String },
  SubmittedReply: {},
  ClickedCancel: {},
  SucceededReply: {},
  FailedReply: { reason: Schema.String },
})

const ReplyEvents = UiSchema.TaggedEnum({ Closed: {} })

/** Answers a thread, or a comment when `replyTo` is set. */
const ReplyFormNoDeps = Html.component({
  name: 'ReplyForm',
  props: Schema.Struct({
    thread: ThreadRef,
    /** The thread itself, which `thread` is only the address of. */
    uri: RecordUri,
    replyTo: Schema.NullOr(RecordUri),
    label: Schema.String,
  }),
  model: Schema.Struct({
    form: CommentValidation.State,
    error: Schema.NullOr(Schema.String),
    sent: Schema.Boolean,
  }),
  message: ReplyMessage,
  events: ReplyEvents,
}).make({
  init: () => ({ form: CommentValidation.init({ text: '' }), error: null, sent: false }),
  update: {
    UpdatedText: ($, { text }) =>
      $.evolve({ form: CommentValidation.change('text', text), error: null, sent: false }),
    SubmittedReply: ($) => {
      const form = CommentValidation.submit($.model.form)
      return Option.match(CommentValidation.validate(form).value, {
        onNone: () => ({ ...$.model, form }),
        onSome: ({ text }) =>
          $.evolve({ form, error: null }).run(
            AddComment.make({
              params: $.props.thread,
              payload: {
                text: text.trim(),
                replyTo: $.props.replyTo,
                thread: $.props.uri,
              },
            }).pipe(
              Command.match({
                onSuccess: () => ReplyMessage.SucceededReply(),
                onFailure: (error) => ReplyMessage.FailedReply({ reason: failureText(error) }),
              }),
            ),
          ),
      })
    },
    ClickedCancel: ($) => $.emit(ReplyEvents.Closed()),
    SucceededReply: ($) =>
      $.set({ form: CommentValidation.init({ text: '' }), error: null, sent: true }).emit(
        ReplyEvents.Closed(),
      ),
    // What they wrote stays in the box.
    FailedReply: ($, { reason }) => $.evolve({ error: reason }),
  },
  view: (h, { error, form, sent }) => {
    const { text } = CommentValidation.validate(form).fields
    const isSending = h.isRunning(AddComment)
    return h.form
      .attr('novalidate', '')
      .class('grid max-w-prose gap-3')
      .on('submit', ReplyMessage.SubmittedReply())
      .children(
        TextArea(h, {
          key: 'text',
          label: h.props.label,
          limit: limits.comment,
          rows: 4,
          value: text.value,
          error: text._tag === 'Invalid' ? text.errors[0] : null,
          onUpdate: (text) => ReplyMessage.UpdatedText({ text }),
        }),
        h.div.class('flex items-center gap-3').children(
          h.button
            .attr('type', 'submit')
            .disabled(isSending)
            .class('button button-primary')
            .children(isSending ? 'Posting…' : 'Post'),
          h.props.replyTo !== null &&
            h.button
              .attr('type', 'button')
              .class('button')
              .on('click', ReplyMessage.ClickedCancel())
              .children('Cancel'),
          h.p
            .attr('role', error === null ? 'status' : 'alert')
            .class('text-sm', error === null ? 'text-muted' : 'text-down')
            .children(error ?? (sent ? 'Posted' : null)),
        ),
      )
  },
})

export const ReplyForm = ReplyFormNoDeps.pipe(
  Component.provide(AddComment.layer.pipe(Layer.provide(ApiClient.layer))),
)
