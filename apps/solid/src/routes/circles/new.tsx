import { useSubmissions } from '@solidjs/router'
import { Title } from '@solidjs/meta'

import { Emblem } from '@/components/Emblem.tsx'
import { Field, FormMessage, issuesFrom, PageTitle } from '@/components/Form.tsx'
import { SignInFirst } from '@/components/SignInFirst.tsx'
import { createCircle } from '@/data/circles.ts'
import { LIMITS } from '@/data/limits.ts'

export default function NewCircle() {
  return (
    <>
      <Title>New circle · Circles</Title>
      <PageTitle>New circle</PageTitle>
      <SignInFirst to="start a circle">
        <NewCircleForm />
      </SignInFirst>
    </>
  )
}

function NewCircleForm() {
  const submissions = useSubmissions(createCircle)
  const issues = () => issuesFrom(submissions.at(-1))
  return (
    <form class="space-y-5 card p-5 sm:p-6" method="post" action={createCircle}>
      <FormMessage message={issues()['form']} />
      <Field name="name" label="Name" limit={LIMITS.name} required issue={issues()['name']} />
      <Field
        name="description"
        label="What is it about?"
        rows={3}
        limit={LIMITS.description}
        issue={issues()['description']}
      />
      <fieldset class="space-y-3">
        <legend class="mb-1.5 text-sm font-semibold">Who can see it?</legend>
        {/* Neither is chosen for them: a private circle must not become public by accident. */}
        <FormMessage message={issues()['visibility']} />
        <VisibilityOption
          value="public"
          title="Public"
          text="Anyone can read it, and anyone signed in can follow it and write. All of it is public on atproto, where other apps can index and copy it."
        />
        <VisibilityOption
          value="private"
          title="Private"
          text="Only people you add can see it, or that it exists. They can also find out who else is in it. This controls access, it isn't encryption: whoever runs this app or a member's server could still read it."
        />
      </fieldset>
      <p class="text-sm text-soft">You can't switch between public and private later.</p>
      <button class="button button-primary">Create circle</button>
    </form>
  )
}

function VisibilityOption(props: { value: 'public' | 'private'; title: string; text: string }) {
  return (
    <label class="flex cursor-pointer gap-3 rounded-xl border border-line p-4 has-checked:border-accent has-checked:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-accent">
      <input class="sr-only" type="radio" name="visibility" value={props.value} required />
      <Emblem class="size-8" circleKey={props.value} private={props.value === 'private'} />
      <span>
        <span class="block font-semibold">{props.title}</span>
        <span class="text-sm text-pretty text-soft">{props.text}</span>
      </span>
    </label>
  )
}
