import { Layer, Option, Schema } from 'effect'
import { Command, Component, Head, Router, UiSchema, Validation } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { CreateCircle, failureText } from '#client/commands'
import { atMost, TextArea, TextField } from '#components/fields'
import { CircleMark } from '#components/marks'
import { CircleRef } from '#domain/Circle'
import { limits } from '#domain/limits'
import { AppRoute } from '#routes'

const Navigation = Router.navigable(AppRoute)

const CircleValidation = Validation.make({
  name: {
    required: 'Give the circle a name',
    rules: atMost(limits.name),
  },
  description: {
    rules: atMost(limits.description),
  },
})

export const NewCircleMessage = UiSchema.TaggedEnum({
  UpdatedField: { name: Schema.Literals(['name', 'description']), value: Schema.String },
  SelectedVisibility: { isPrivate: Schema.Boolean },
  SubmittedForm: {},
  SucceededCreate: { circle: CircleRef },
  FailedCreate: { reason: Schema.String },
})

const NewCirclePageNoDeps = Html.component({
  name: 'NewCirclePage',
  model: Schema.Struct({
    form: CircleValidation.State,
    /** Null until they choose. A private circle must not become public by accident. */
    isPrivate: Schema.NullOr(Schema.Boolean),
    isChoiceMissing: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: NewCircleMessage,
}).make({
  init: () => ({
    form: CircleValidation.init({ name: '', description: '' }),
    isPrivate: null,
    isChoiceMissing: false,
    error: null,
  }),
  update: {
    UpdatedField: ($, { name, value }) =>
      $.evolve({ form: CircleValidation.change(name, value), error: null }),
    SelectedVisibility: ($, { isPrivate }) => $.evolve({ isPrivate, isChoiceMissing: false }),
    SubmittedForm: ($) => {
      const form = CircleValidation.submit($.model.form)
      const { isPrivate } = $.model
      const values = CircleValidation.validate(form).value
      if (isPrivate === null || Option.isNone(values)) {
        return $.evolve({ form, isChoiceMissing: isPrivate === null })
      }
      return $.evolve({ form, error: null }).run(
        CreateCircle.make({
          payload: {
            name: values.value.name.trim(),
            description: values.value.description.trim(),
            isPrivate,
          },
        }).pipe(
          Command.match({
            onSuccess: (circle) => NewCircleMessage.SucceededCreate({ circle }),
            onFailure: (error) => NewCircleMessage.FailedCreate({ reason: failureText(error) }),
          }),
        ),
      )
    },
    SucceededCreate: ($, { circle }) =>
      $.run(Navigation.Circle.replace({ params: circle }).pipe(Command.asNoop)),
    FailedCreate: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title('Start a circle')],
  view: (h, { error, form, isChoiceMissing, isPrivate }) => {
    const { description, name } = CircleValidation.validate(form).fields
    const isCreating = h.isRunning(CreateCircle)
    const choice = (value: boolean, title: string, text: string) =>
      h.label.class('choice').children(
        h.input
          .attrs({ type: 'radio', name: 'visibility', value: value ? 'private' : 'public' })
          .class('sr-only')
          .checked(isPrivate === value)
          .on('change', NewCircleMessage.SelectedVisibility({ isPrivate: value })),
        CircleMark(h, { key: title, isPrivate: value }, 'large'),
        h.span
          .class('grid gap-1')
          .children(
            h.span.class('font-bold').children(title),
            h.span.class('text-sm text-muted').children(text),
          ),
      )
    return h.div(
      h.header.class('page-header').children(h.h1.class('page-title').children('Start a circle')),
      h.form
        .attr('novalidate', '')
        .class('grid max-w-prose gap-6')
        .on('submit', NewCircleMessage.SubmittedForm())
        .children(
          TextField(h, {
            key: 'name',
            label: 'Name',
            limit: limits.name,
            value: name.value,
            error: name._tag === 'Invalid' ? name.errors[0] : null,
            attributes: { autocomplete: 'off' },
            onUpdate: (value) => NewCircleMessage.UpdatedField({ name: 'name', value }),
          }),
          TextArea(h, {
            key: 'description',
            label: 'What is it about?',
            limit: limits.description,
            hint: 'Optional',
            rows: 3,
            value: description.value,
            error: description._tag === 'Invalid' ? description.errors[0] : null,
            onUpdate: (value) => NewCircleMessage.UpdatedField({ name: 'description', value }),
          }),
          h.fieldset
            .attr('aria-describedby', isChoiceMissing ? 'visibility-error' : undefined)
            .class('grid gap-3')
            .children(
              h.legend.class('pb-2 font-semibold').children('Who can see it?'),
              isChoiceMissing &&
                h.p
                  .attrs({ id: 'visibility-error', role: 'alert' })
                  .class('text-sm text-down')
                  .children('Choose who can see the circle'),
              choice(
                false,
                'Public',
                'Anyone can read it, and anyone signed in can follow it and write. All of it is public on atproto, where other apps can index and copy it.',
              ),
              choice(
                true,
                'Private',
                'Only people you add can see it or find out that it exists. They can also find out who else is in it. This controls access, it isn’t encryption: whoever runs this app or a member’s server could still read it.',
              ),
              h.p.class('text-sm text-muted').children('You can’t change this later.'),
            ),
          h.div.class('flex items-center gap-3').children(
            h.button
              .attr('type', 'submit')
              .disabled(isCreating)
              .class('button button-primary')
              .children(isCreating ? 'Creating…' : 'Create the circle'),
            error !== null && h.p.attr('role', 'alert').class('text-sm text-down').children(error),
          ),
        ),
    )
  },
})

export const NewCirclePage = NewCirclePageNoDeps.pipe(
  Component.provide(CreateCircle.layer.pipe(Layer.provide(ApiClient.layer))),
)
