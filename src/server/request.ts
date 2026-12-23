import 'server-only'

import type { StartRequestEvent } from '@solidjs/vite-plugin'
import { getRequestEvent } from '@solidjs/web'

import type { Access } from './access.ts'

declare module '@solidjs/web' {
  interface RequestEventLocals {
    /** Set by src/middleware.ts. One object per request, shared by everything that runs in it. */
    access?: Access
  }
}

/** What the current request's viewer may see and do. */
export function currentAccess(): Access {
  const access = requestEvent().locals.access
  if (!access) throw new Error('src/middleware.ts did not run')
  return access
}

export function requestEvent(): StartRequestEvent {
  const event = getRequestEvent()
  if (!event) throw new Error('No request in scope')
  return event
}
