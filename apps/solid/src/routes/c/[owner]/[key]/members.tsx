import { createMemo, For, Show } from 'solid-js'
import type { RouteProps } from '@solidjs/router'
import { useSubmissions } from '@solidjs/router'
import { defineFileRoute } from '@solidjs/router/fs'

import { BackToCircle } from '@/components/CirclePage.tsx'
import {
  clearSent,
  Field,
  PerAddress,
  FormMessage,
  issuesFrom,
  PageTitle,
} from '@/components/Form.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { NotFound } from '@/components/Notice.tsx'
import { PageName } from '@/components/PageName.tsx'
import { displayName, PersonName } from '@/components/Person.tsx'
import { isSameAddress } from '@/data/address.ts'
import type { CircleAddress } from '@/data/address.ts'
import { addMember, getCircle, getMembers, removeMember } from '@/data/circles.ts'
import type { Person } from '@/server/people.ts'

export const route = defineFileRoute('/c/:owner/:key/members', {})

export default function Members(props: RouteProps<typeof route>) {
  const address = createMemo(() => ({ owner: props.params.owner, key: props.params.key }))
  const detail = createLoaded(getCircle, () => [address()])
  const members = createLoaded(getMembers, () => [address()])
  return (
    <Show when={detail()} fallback={<NotFound />}>
      {(found) => (
        <Show when={members()} fallback={<NotFound />}>
          {(people) => (
            <>
              <PageName kind="Members" title="Members · Circles" circle={found().circle} />
              <BackToCircle circle={found().circle} />
              <PageTitle>Members</PageTitle>
              <PerAddress address={address()}>
                <AddMember address={address()} />
              </PerAddress>
              <MemberList address={address()} owner={found().circle.owner} people={people()} />
              <p class="text-sm text-pretty text-soft">
                Someone you remove loses access here right away, and what they wrote disappears from
                the circle. They keep whatever they already read or copied.
              </p>
            </>
          )}
        </Show>
      )}
    </Show>
  )
}

function AddMember(props: { address: CircleAddress }) {
  let form!: HTMLFormElement
  const isOurs = ([address]: Parameters<typeof addMember>) => isSameAddress(address, props.address)
  const submissions = useSubmissions(addMember, isOurs)
  const issues = () => issuesFrom(submissions.at(-1))
  addMember.onSubmit(() => {
    for (const submission of submissions) submission.clear()
  })
  addMember.onSettled((submission) => {
    if (!submission.error && isOurs(submission.input)) clearSent(form, submission.input[1])
  })
  return (
    <form
      ref={form}
      class="space-y-4 card p-5"
      method="post"
      action={addMember.with(props.address)}
    >
      <FormMessage message={issues()['form']} />
      <Field
        name="handle"
        label="Add someone by handle"
        placeholder="wren.test"
        hint="They can read and post right away. Send them the circle's address to let them know."
        autocomplete="off"
        required
        issue={issues()['handle']}
      />
      <button class="button button-primary">Add member</button>
    </form>
  )
}

function MemberList(props: { address: CircleAddress; owner: Person; people: Person[] }) {
  const submissions = useSubmissions(removeMember, ([address]) =>
    isSameAddress(address, props.address),
  )
  return (
    <section class="divide-y divide-line card px-5">
      <FormMessage message={issuesFrom(submissions.at(-1))['form']} />
      <ul class="divide-y divide-line">
        <li class="flex min-h-14 items-center justify-between gap-3">
          <PersonName person={props.owner} />
          <span class="text-sm text-soft">Owner</span>
        </li>
        <For each={props.people} keyed={(person) => person.did}>
          {(person) => (
            <li class="flex min-h-14 items-center justify-between gap-3">
              <PersonName person={person()} />
              <form method="post" action={removeMember.with(props.address, person().did)}>
                <button class="button">
                  Remove<span class="sr-only"> {displayName(person())}</span>
                </button>
              </form>
            </li>
          )}
        </For>
      </ul>
    </section>
  )
}
