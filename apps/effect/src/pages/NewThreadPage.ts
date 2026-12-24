import { Layer, Option, Schema } from 'effect'
import { Command, Component, Head, Router, UiSchema, Validation } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { CreateThread, failureText } from '#client/commands'
import { GetCircle } from '#client/queries'
import { atMost, TextArea, TextField } from '#components/fields'
import { CircleMark } from '#components/marks'
import { Answer, isNotFound, onAnswer, OutdatedNote } from '#components/states'
import { circleHref } from '#components/threads'
import { ThreadRef } from '#domain/Circle'
import { limits } from '#domain/limits'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const Navigation = Router.navigable(AppRoute)

const ThreadValidation = Validation.make({
  title: {
    required: 'Give the thread a title',
    rules: [atMost(limits.title)],
  },
  text: {
    required: 'Write something to start with',
    rules: [atMost(limits.post)],
  },
})

export const NewThreadMessage = UiSchema.TaggedEnum({
  Answered: { isRefused: Schema.Boolean },
  /** With the `uri` of the circle the page shows. */
  UpdatedField: {
    name: Schema.Literals(['title', 'text']),
    value: Schema.String,
    circle: Schema.String,
  },
  SubmittedForm: { circle: Schema.String },
  SucceededCreate: { thread: ThreadRef },
  FailedCreate: { reason: Schema.String },
})

const isOther = (draft: { readonly circle: string | null }, circle: string) =>
  draft.circle !== null && draft.circle !== circle
const moved = 'This address leads to a different circle now. Copy your text and reload the page.'

const NewThreadPageNoDeps = Html.component({
  name: 'NewThreadPage',
  props: Schema.Struct({ route: AppRoute.subset(['NewThread']) }),
  model: Schema.Struct({
    form: ThreadValidation.State,
    /**
     * The circle the draft is for. An address can come to mean another one, and
     * nothing may go from a private circle to somewhere else.
     */
    circle: Schema.NullOr(Schema.String),
    error: Schema.NullOr(Schema.String),
    isRefused: Schema.Boolean,
  }),
  message: NewThreadMessage,
  events: PageEvents,
  queries: {
    circle: {
      query: GetCircle,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => onAnswer(result, NewThreadMessage.Answered),
    },
  },
}).make({
  init: () => ({
    form: ThreadValidation.init({ title: '', text: '' }),
    circle: null,
    error: null,
    isRefused: false,
  }),
  update: {
    Answered: ($, { isRefused }) =>
      isNotFound($.queries.circle)
        ? $.evolve({ isRefused }).emit(PageEvents.Missed())
        : $.evolve({ isRefused }),
    UpdatedField: ($, { circle, name, value }) =>
      isOther($.model, circle)
        ? $.evolve({ error: moved })
        : $.evolve({ form: ThreadValidation.change(name, value), circle, error: null }),
    SubmittedForm: ($, { circle }) => {
      if (isOther($.model, circle)) return $.evolve({ error: moved })
      const form = ThreadValidation.submit($.model.form)
      return Option.match(ThreadValidation.validate(form).value, {
        onNone: () => ({ ...$.model, form }),
        onSome: ({ text, title }) =>
          $.evolve({ form, error: null }).run(
            CreateThread.make({
              params: $.props.route.params,
              payload: { title: title.trim(), text: text.trim(), circle },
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
  view: (h, { error, form, isRefused }) =>
    Answer(h, {
      result: h.queries.circle,
      isRefused,
      loading: 'Loading the circle',
      show: (circle) => {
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
            .on('submit', NewThreadMessage.SubmittedForm({ circle: circle.uri }))
            .children(
              TextField(h, {
                key: 'title',
                label: 'Title',
                limit: limits.title,
                value: title.value,
                error: title._tag === 'Invalid' ? title.errors[0] : null,
                attributes: { autocomplete: 'off' },
                onUpdate: (value) =>
                  NewThreadMessage.UpdatedField({
                    name: 'title',
                    value,
                    circle: circle.uri,
                  }),
              }),
              TextArea(h, {
                key: 'text',
                label: 'Text',
                limit: limits.post,
                rows: 8,
                value: text.value,
                error: text._tag === 'Invalid' ? text.errors[0] : null,
                onUpdate: (value) =>
                  NewThreadMessage.UpdatedField({
                    name: 'text',
                    value,
                    circle: circle.uri,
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
          OutdatedNote(h, h.queries.circle),
        )
      },
    }),
})

export const NewThreadPage = NewThreadPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetCircle.layer, CreateThread.layer).pipe(Layer.provide(ApiClient.layer)),
  ),
)
