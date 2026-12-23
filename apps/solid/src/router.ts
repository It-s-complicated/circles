import { createRouter, intentPreload } from '@solidjs/router'
import { fileRoutes } from '@solidjs/router/fs'
import { pageRoutes } from 'virtual:file-routes'

export const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  // Code only. Page data is fetched on the actual visit, so that access to a
  // private circle is checked then and not when a link was hovered.
  preloadLinks: intentPreload({ data: false }),
})

export const { paths } = Router
