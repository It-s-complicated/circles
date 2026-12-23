/** What `pnpm build` writes, so `pnpm check` also works before a build. */
declare module '*/dist/server/index.js' {
  export const handler: (request: Request) => Promise<Response>
  export const dispose: () => Promise<void>
}
