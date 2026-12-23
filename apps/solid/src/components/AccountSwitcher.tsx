import { For } from 'solid-js'
import { useLocation } from '@solidjs/router'

import { SEED_USERS } from '../../network/seed-data.ts'

/** Development only: becomes a seeded person in one click. See src/server/auth/dev.ts. */
export default function AccountSwitcher() {
  const location = useLocation()
  return (
    <footer class="mb-4 rounded-2xl border border-dashed border-line p-3">
      <form method="post" action="/oauth/dev" class="flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="returnTo" value={location.pathname} />
        <span class="text-soft">Development: continue as</span>
        <For each={SEED_USERS}>
          {(name) => (
            <button
              name="user"
              value={name}
              class="min-h-8 rounded-full border border-line px-3 font-medium hover:border-accent"
            >
              {name}
            </button>
          )}
        </For>
      </form>
    </footer>
  )
}
