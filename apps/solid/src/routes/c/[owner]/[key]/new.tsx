import { createMemo, Show } from 'solid-js'
import type { RouteProps } from '@solidjs/router'
import { useSubmissions } from '@solidjs/router'
import { defineFileRoute } from '@solidjs/router/fs'

import { BackToCircle } from '@/components/CirclePage.tsx'
import { Field, PerAddress, FormMessage, issuesFrom, PageTitle } from '@/components/Form.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { NotFound } from '@/components/Notice.tsx'
import { PageName } from '@/components/PageName.tsx'
import { SignInFirst } from '@/components/SignInFirst.tsx'
import { isSameAddress } from '@/data/address.ts'
import type { CircleAddress } from '@/data/address.ts'
import { createThread, getCircle } from '@/data/circles.ts'
import { LIMITS } from '@/data/limits.ts'

export const route = defineFileRoute('/c/:owner/:key/new', {})

export default function NewThread(props: RouteProps<typeof route>) {
  const address = createMemo(() => ({ owner: props.params.owner, key: props.params.key }))
  const detail = createLoaded(getCircle, () => [address()])
  return (
    <Show when={detail()} fallback={<NotFound />}>
      {(found) => (
        <>
          <PageName
            kind="New thread"
            title={`New thread · ${found().circle.name}`}
            circle={found().circle}
          />
          <BackToCircle circle={found().circle} />
          <PageTitle>New thread</PageTitle>
          <SignInFirst to="start a thread">
            <PerAddress address={address()}>
              <NewThreadForm address={address()} />
            </PerAddress>
          </SignInFirst>
        </>
      )}
    </Show>
  )
}

function NewThreadForm(props: { address: CircleAddress }) {
  const submissions = useSubmissions(createThread, ([address]) =>
    isSameAddress(address, props.address),
  )
  const issues = () => issuesFrom(submissions.at(-1))
  return (
    <form class="space-y-5 card p-5 sm:p-6" method="post" action={createThread.with(props.address)}>
      <FormMessage message={issues()['form']} />
      <Field
        name="title"
        label="Title"
        maxlength={LIMITS.title}
        required
        issue={issues()['title']}
      />
      <Field
        name="text"
        label="What's on your mind?"
        rows={6}
        maxlength={LIMITS.text}
        required
        issue={issues()['text']}
      />
      <button class="button button-primary">Post thread</button>
    </form>
  )
}
