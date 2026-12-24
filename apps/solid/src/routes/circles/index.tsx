import { For, Show } from 'solid-js'
import { Title } from '@solidjs/meta'

import { Emblem } from '@/components/Emblem.tsx'
import { PageTitle } from '@/components/Form.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { Notice } from '@/components/Notice.tsx'
import { countOf, PrivateTag } from '@/components/Threads.tsx'
import { circlePath } from '@/data/address.ts'
import { getCircles } from '@/data/circles.ts'

export default function AllCircles() {
  const circles = createLoaded(getCircles, () => [])
  return (
    <>
      <Title>All circles · Circles</Title>
      <PageTitle>All circles</PageTitle>
      <ul class="space-y-3">
        <For
          each={circles()}
          keyed={({ circle }) => circlePath(circle)}
          fallback={
            <li>
              <Notice title="No circles yet">
                <a class="button button-primary" href="/circles/new">
                  Start the first one
                </a>
              </Notice>
            </li>
          }
        >
          {(detail) => (
            <li class="relative flex gap-4 card p-4 hover:border-accent sm:p-5">
              <Emblem circleKey={detail().circle.key} private={detail().circle.private} />
              <div class="min-w-0">
                <h2 class="text-lg">
                  <a class="after:absolute after:inset-0" href={circlePath(detail().circle)}>
                    {detail().circle.name}
                  </a>
                </h2>
                <p class="text-pretty wrap-anywhere text-soft">{detail().circle.description}</p>
                <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-soft">
                  <Show when={detail().circle.private}>
                    <PrivateTag />
                  </Show>
                  {countOf(detail().followers, 'follower')}
                  {detail().isFollowing ? ' · you follow it' : ''}
                </p>
              </div>
            </li>
          )}
        </For>
      </ul>
    </>
  )
}
