import { Layer, Schema } from 'effect'
import { Command, Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ApiClient } from '#client/ApiClient'
import { AddMember, failureText, RemoveMember } from '#client/commands'
import { ListMembers } from '#client/queries'
import { TextField } from '#components/fields'
import { Answer, isNotFound, onAnswer, OutdatedNote } from '#components/states'
import { circleHref } from '#components/threads'
import { Actor } from '#domain/Circle'
import { AppRoute } from '#routes'
import { PageEvents } from './events.ts'

const MembersMessage = UiSchema.TaggedEnum({
  Answered: { isRefused: Schema.Boolean },
  UpdatedName: { name: Schema.String },
  SubmittedForm: {},
  ClickedRemove: Actor.fields,
  ChangedMembers: { notice: Schema.String, isAdded: Schema.Boolean },
  FailedChange: { reason: Schema.String },
})

const MembersPageNoDeps = Html.component({
  name: 'MembersPage',
  props: Schema.Struct({ route: AppRoute.subset(['Members']) }),
  model: Schema.Struct({
    name: Schema.String,
    notice: Schema.String,
    error: Schema.NullOr(Schema.String),
    isRefused: Schema.Boolean,
  }),
  message: MembersMessage,
  events: PageEvents,
  queries: {
    members: {
      query: ListMembers,
      args: ({ props }) => ({ params: props.route.params }),
      onChange: (result) => onAnswer(result, MembersMessage.Answered),
    },
  },
}).make({
  init: () => ({ name: '', notice: '', error: null, isRefused: false }),
  update: {
    Answered: ($, { isRefused }) =>
      isNotFound($.queries.members)
        ? $.evolve({ isRefused }).emit(PageEvents.Missed())
        : $.evolve({ isRefused }),
    UpdatedName: ($, { name }) => $.evolve({ name, error: null }),
    SubmittedForm: ($) => {
      const member = $.model.name.trim().replace(/^@/, '')
      if (member === '') return $.evolve({ error: 'Enter the name of an account' })
      return $.evolve({ notice: '', error: null }).run(
        AddMember.make({ params: { ...$.props.route.params, member } }).pipe(
          Command.match({
            onSuccess: () =>
              MembersMessage.ChangedMembers({ notice: `${member} is in`, isAdded: true }),
            onFailure: (error) => MembersMessage.FailedChange({ reason: failureText(error) }),
          }),
        ),
      )
    },
    ClickedRemove: ($, { did, name }) =>
      $.evolve({ notice: '', error: null }).run(
        RemoveMember.make({ params: { ...$.props.route.params, member: did } }).pipe(
          Command.match({
            onSuccess: () =>
              MembersMessage.ChangedMembers({ notice: `${name} is out`, isAdded: false }),
            onFailure: (error) => MembersMessage.FailedChange({ reason: failureText(error) }),
          }),
        ),
      ),
    ChangedMembers: ($, { isAdded, notice }) =>
      $.evolve({ notice, name: (name) => (isAdded ? '' : name) }),
    FailedChange: ($, { reason }) => $.evolve({ error: reason }),
  },
  head: () => [Head.title('Members')],
  view: (h, { error, isRefused, name, notice }) => {
    const isBusy = h.isRunning(AddMember) || h.isRunning(RemoveMember)
    return Answer(h, {
      result: h.queries.members,
      isRefused,
      loading: 'Loading the members',
      show: (members) =>
        h.div(
          h.header
            .class('grid gap-2 py-6')
            .children(
              h.p(
                h.a
                  .attr('href', circleHref(h.props.route.params))
                  .class('link text-sm')
                  .children('Back to the circle'),
              ),
              h.h1.class('page-title').children('Members'),
              h.p
                .class('max-w-prose text-muted')
                .children(
                  'Besides you, only these people can see this circle. When you remove someone, they lose access right away, and what they wrote leaves the circle with them.',
                ),
            ),
          h.form
            .attr('novalidate', '')
            .class('grid max-w-prose gap-3')
            .on('submit', MembersMessage.SubmittedForm())
            .children(
              TextField(h, {
                key: 'name',
                label: 'Add someone',
                hint: 'Their full account name, like mara.test',
                value: name,
                error,
                attributes: { autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' },
                onUpdate: (value) => MembersMessage.UpdatedName({ name: value }),
              }),
              h.div
                .class('flex items-center gap-3')
                .children(
                  h.button
                    .attr('type', 'submit')
                    .disabled(isBusy)
                    .class('button button-primary')
                    .children('Add'),
                  h.p.attr('role', 'status').class('text-sm text-muted').children(notice),
                ),
            ),
          members.length === 0
            ? h.p.class('py-8 text-muted').children("You haven't added anyone yet.")
            : h.ul.class('py-6').children(
                members.map((member) =>
                  h.li
                    .key(member.did)
                    .class('flex items-center justify-between gap-4 border-t border-line py-3')
                    .children(
                      h.span.class('font-semibold wrap-anywhere').children(member.name),
                      h.button
                        .attrs({ type: 'button', 'aria-label': `Remove ${member.name}` })
                        .disabled(isBusy)
                        .class('button')
                        .on('click', MembersMessage.ClickedRemove(member))
                        .children('Remove'),
                    ),
                ),
              ),
          OutdatedNote(h, h.queries.members),
        ),
    })
  },
})

export const MembersPage = MembersPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(ListMembers.layer, AddMember.layer, RemoveMember.layer).pipe(
      Layer.provide(ApiClient.layer),
    ),
  ),
)
