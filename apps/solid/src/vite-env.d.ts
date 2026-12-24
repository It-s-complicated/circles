/// <reference types="vite/client" />
/// <reference types="@solidjs/vite-plugin/boundary-modules" />
/// <reference types="../file-routes.d.ts" />

/** As HTML, see the `markdown` plugin in vite.config.ts. */
declare module '*.md' {
  const html: string
  export default html
}
