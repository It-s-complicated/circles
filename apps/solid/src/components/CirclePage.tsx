import type { ParentProps } from 'solid-js'
import { Show } from 'solid-js'
import { useSubmissions } from '@solidjs/router'

import type { CircleAddress } from '@/data/address.ts'
import { circlePath, isSameAddress } from '@/data/address.ts'
import { followCircle, getViewer } from '@/data/circles.ts'
import type { CircleDetail } from '@/server/feeds.ts'

import { createLoaded } from './Loaded.tsx'
import { Emblem } from './Emblem.tsx'
import { FormMessage, issuesFrom } from './Form.tsx'
import { PersonName } from './Person.tsx'
import { countOf, PrivateTag } from './Threads.tsx'

/** The header of a circle's page: what it is, and following it. */
export function CircleHeader(props: { detail: CircleDetail; address: CircleAddress }) {
  const viewer = createLoaded(getViewer, () => [])
  const submissions = useSubmissions(followCircle, ([address]) =>
    isSameAddress(address, props.address),
  )
  followCircle.onSubmit(() => {
    for (const submission of submissions) submission.clear()
  })
  return (
    <header class="space-y-4 card p-5 sm:p-6">
      <div class="flex gap-4">
        <Emblem
          class="size-14 sm:size-16"
          circleKey={props.detail.circle.key}
          private={props.detail.circle.private}
        />
        <div class="min-w-0">
          <h1 class="text-2xl leading-tight tracking-tight wrap-anywhere sm:text-3xl">
            {props.detail.circle.name}
          </h1>
          <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-soft">
            <Show when={props.detail.circle.private}>
              <PrivateTag />
            </Show>
            {countOf(props.detail.followers, 'follower')} · by{' '}
            <PersonName person={props.detail.circle.owner} />
          </p>
        </div>
      </div>
      <Show when={props.detail.circle.description}>
        <p class="text-pretty wrap-anywhere">{props.detail.circle.description}</p>
      </Show>
      <Show when={props.detail.circle.private}>
        <p class="text-sm text-pretty text-soft">
          {props.detail.isOwner
            ? 'Only people you add can see this circle, or that it exists.'
            : 'Only its members can see this circle. Follow it to have its threads on your home page. Unfollowing keeps your access, and only its owner can remove you.'}
        </p>
      </Show>
      <Show when={viewer()}>
        <div class="flex flex-wrap gap-3">
          <a class="button button-primary" href={`${circlePath(props.detail.circle)}/new`}>
            New thread
          </a>
          <form method="post" action={followCircle.with(props.address, !props.detail.isFollowing)}>
            <button class="button">{props.detail.isFollowing ? 'Unfollow' : 'Follow'}</button>
          </form>
          <Show when={props.detail.circle.private && props.detail.isOwner}>
            <a class="button" href={`${circlePath(props.detail.circle)}/members`}>
              Members
            </a>
          </Show>
        </div>
      </Show>
      <FormMessage message={issuesFrom(submissions.at(-1))['form']} />
    </header>
  )
}

/** A way back to the circle, above pages inside it. */
export function BackToCircle(props: ParentProps<{ circle: CircleDetail['circle'] }>) {
  return (
    <a
      class="inline-flex items-center gap-2 font-semibold hover:text-accent"
      href={circlePath(props.circle)}
    >
      <Emblem class="size-6" circleKey={props.circle.key} private={props.circle.private} />
      {props.circle.name}
      <Show when={props.circle.private}>
        <PrivateTag />
      </Show>
    </a>
  )
}
