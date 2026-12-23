import { createMemo, Show } from 'solid-js'
import type { RouteProps } from '@solidjs/router'
import { useLocation } from '@solidjs/router'
import { defineFileRoute } from '@solidjs/router/fs'
import { Title } from '@solidjs/meta'

import { CircleHeader } from '@/components/CirclePage.tsx'
import { NotFound, Notice } from '@/components/Notice.tsx'
import { SortLinks, Threads } from '@/components/Threads.tsx'
import { getCircle, getCircleThreads } from '@/data/circles.ts'

export const route = defineFileRoute('/c/:owner/:key', {})

export default function CirclePage(props: RouteProps<typeof route>) {
  const location = useLocation()
  const address = createMemo(() => ({ owner: props.params.owner, key: props.params.key }))
  const detail = createMemo(() => getCircle(address()))
  const threads = createMemo(() =>
    getCircleThreads(
      address(),
      String(location.query['sort'] ?? ''),
      Number(location.query['page'] ?? 1),
    ),
  )
  return (
    <Show when={detail()} fallback={<NotFound />}>
      {(found) => (
        <>
          <Title>{found().circle.name} · Circles</Title>
          <CircleHeader detail={found()} address={address()} />
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-xl">Threads</h2>
            <SortLinks />
          </div>
          <Show when={threads()}>
            {(page) => (
              <Threads
                page={page()}
                inCircle
                empty={
                  <Notice title="Nobody has said anything yet">
                    <p>The first thread sets the tone.</p>
                  </Notice>
                }
              />
            )}
          </Show>
        </>
      )}
    </Show>
  )
}
