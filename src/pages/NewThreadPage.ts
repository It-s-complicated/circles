import { Layer, Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema, Validation } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { CreateThread, failureText } from '#client/commands'
import { GetCircle } from '#client/queries'
import { TextArea, TextField } from '#components/fields'
import { CircleMark } from '#components/marks'
import { Failure, isNotFound, Loading } from '#components/states'
import { circleHref } from '#components/threads'
import { limits, ThreadRef } from '#domain/Circle'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const Navigation = Router.navigable(AppRoute)

const ThreadValidation = Validation.make({
  title: {
    required: 'Give the thread a title',
    rules: [Validation.Rule.maxLength(limits.title, `At most ${limits.title} characters`)],
  },
  text: {
    required: 'Write something to start with',
    rules: [Validation.Rule.maxLength(limits.text, 'That is too long for one post')],
  },
})

export const NewThreadMessage = UiSchema.TaggedEnum({
  FailedLoad: {},
  /** With the kind of circle the page shows. */
  UpdatedField: {
    name: Schema.Literals(['title', 'text']),
    value: Schema.String,
    isPrivate: Schema.Boolean,
  },
  SubmittedForm: { isPrivate: Schema.Boolean },
  SucceededCreate: { thread: ThreadRef },
  FailedCreate: { reason: Schema.String },
})

const isOther = (draft: { readonly isPrivate: boolean | null }, isPrivate: boolean) =>
  draft.isPrivate !== null && draft.isPrivate !== isPrivate
const moved = 'This address leads to a different circle now. Copy your text and reload the page.'

const NewThreadPageNoDeps = Html.component({
  name: 'NewThreadPage',
  props: Schema.Struct({ route: AppRoute.subset(['NewThread']) }),
  model: Schema.Struct({
    form: ThreadValidation.State,
    /**
     * The kind of circle the draft is for. A public circle can take over the
     * address of a private one, and nothing may go from one to the other.
     */
    isPrivate: Schema.NullOr(Schema.Boolean),
    error: Schema.NullOr(Schema.String),
  }),
  message: NewThreadMessage,
  events: PageEvents,
  queries: {
    circle: {
      query: GetCircle,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => (isNotFound(result) ? NewThreadMessage.FailedLoad() : undefined),
    },
  },
}).make({
  init: () => ({
    form: ThreadValidation.init({ title: '', text: '' }),
    isPrivate: null,
    error: null,
  }),
  update: {
    FailedLoad: ($) => $.emit(PageEvents.Missed()),
    UpdatedField: ($, { isPrivate, name, value }) =>
      isOther($.model, isPrivate)
        ? $.evolve({ error: moved })
        : $.evolve({ form: ThreadValidation.change(name, value), isPrivate, error: null }),
    SubmittedForm: ($, { isPrivate }) => {
      if (isOther($.model, isPrivate)) return $.evolve({ error: moved })
      const form = ThreadValidation.submit($.model.form)
      return Option.match(ThreadValidation.validate(form).value, {
        onNone: () => ({ ...$.model, form }),
        onSome: ({ text, title }) =>
          $.evolve({ form, error: null }).run(
            CreateThread.make({
              params: $.props.route.params,
              payload: { title: title.trim(), text: text.trim(), isPrivate },
            }).pipe(
              Command.match({
                onSuccess: (thread) => NewThreadMessage.SucceededCreate({ thread }),
                onFailure: (error) => NewThreadMessage.FailedCreate({ reason: failureText(error) }),
              }),
            ),
          ),
      })
    },
    SucceededCreate: ($, { thread }) =>
      $.run(Navigation.Thread.replace({ params: thread }).pipe(Command.asNoop)),
    FailedCreate: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title('New thread')],
  view: (h, { error, form }) =>
    AsyncResult.match(h.queries.circle, {
      onInitial: () => Loading(h, 'Loading the circle'),
      onFailure: (failure) => Failure(h, failure),
      onSuccess: ({ value: circle }) => {
        const { text, title } = ThreadValidation.validate(form).fields
        const isPosting = h.isRunning(CreateThread)
        return h.div(
          h.header
            .class('grid gap-2 py-6')
            .children(
              h.p
                .class('flex items-center gap-2 text-sm text-muted')
                .children(
                  CircleMark(h, circle),
                  h.a
                    .attr('href', circleHref(circle))
                    .class('font-semibold text-ink hover:underline')
                    .children(circle.name),
                  circle.isPrivate && h.span.class('tag').children('Private'),
                ),
              h.h1.class('page-title').children('New thread'),
            ),
          h.form
            .attr('novalidate', '')
            .class('grid max-w-prose gap-6')
            .on('submit', NewThreadMessage.SubmittedForm({ isPrivate: circle.isPrivate }))
            .children(
              TextField(h, {
                key: 'title',
                label: 'Title',
                value: title.value,
                error: title._tag === 'Invalid' ? title.errors[0] : null,
                attributes: { autocomplete: 'off' },
                onUpdate: (value) =>
                  NewThreadMessage.UpdatedField({
                    name: 'title',
                    value,
                    isPrivate: circle.isPrivate,
                  }),
              }),
              TextArea(h, {
                key: 'text',
                label: 'Text',
                rows: 8,
                value: text.value,
                error: text._tag === 'Invalid' ? text.errors[0] : null,
                onUpdate: (value) =>
                  NewThreadMessage.UpdatedField({
                    name: 'text',
                    value,
                    isPrivate: circle.isPrivate,
                  }),
              }),
              h.div.class('flex items-center gap-3').children(
                h.button
                  .attr('type', 'submit')
                  .disabled(isPosting)
                  .class('button button-primary')
                  .children(isPosting ? 'Posting…' : 'Post the thread'),
                error !== null &&
                  h.p.attr('role', 'alert').class('text-sm text-down').children(error),
              ),
            ),
        )
      },
    }),
})

export const NewThreadPage = NewThreadPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetCircle.layer, CreateThread.layer).pipe(Layer.provide(ApiClient.layer)),
  ),
)
