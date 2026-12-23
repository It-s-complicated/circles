import { createRouter, intentPreload, revalidate } from '@solidjs/router'
import { fileRoutes } from '@solidjs/router/fs'
import { pageRoutes } from 'virtual:file-routes'

export const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  // Code only. Page data is fetched on the actual visit, so that access to a
  // private circle is checked then and not when a link was hovered.
  preloadLinks: intentPreload({ data: false }),
})

// Going back shows what the router loaded up to three minutes ago, and the viewer
// may have lost access since. Listeners on `window` run in the order they were
// added, so this one drops the old data before the router reads it.
if (!import.meta.env.SSR) window.addEventListener('popstate', () => revalidate())

export const { paths } = Router
