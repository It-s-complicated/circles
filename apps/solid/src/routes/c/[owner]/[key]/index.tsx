import { createMemo, Show } from 'solid-js'
import type { RouteProps } from '@solidjs/router'
import { useLocation } from '@solidjs/router'
import { defineFileRoute } from '@solidjs/router/fs'

import { CircleHeader } from '@/components/CirclePage.tsx'
import { createLoaded } from '@/components/Loaded.tsx'
import { NotFound, Notice } from '@/components/Notice.tsx'
import { PageName } from '@/components/PageName.tsx'
import { SortLinks, Threads } from '@/components/Threads.tsx'
import { getCirclePage } from '@/data/circles.ts'

export const route = defineFileRoute('/c/:owner/:key', {})

export default function CirclePage(props: RouteProps<typeof route>) {
  const location = useLocation()
  const address = createMemo(() => ({ owner: props.params.owner, key: props.params.key }))
  const view = createLoaded(getCirclePage, () => [
    address(),
    String(location.query['sort'] ?? ''),
    Number(location.query['page'] ?? 1),
  ])
  return (
    <Show when={view()} fallback={<NotFound />}>
      {(found) => (
        <>
          <PageName
            kind="Circle"
            circle={found().circle}
            title={`${found().circle.name} · Circles`}
            about={found().circle.description}
          />
          <CircleHeader detail={found()} address={address()} />
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-xl">Threads</h2>
            <SortLinks />
          </div>
          <Threads
            page={found().threads}
            inCircle
            empty={
              <Notice title="Nobody has said anything yet">
                <p>The first thread sets the tone.</p>
              </Notice>
            }
          />
        </>
      )}
    </Show>
  )
}
