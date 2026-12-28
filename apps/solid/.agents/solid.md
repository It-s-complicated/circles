# Solid 2

[Solid for AI tools](https://docs.solidjs.com/guides/ai-tools/) explains the guides that ship
with Solid. Paths below are relative to `apps/solid` and match the installed version.

- Before editing, read `node_modules/solid-js/skills/solid-2.0/SKILL.md` and check unfamiliar
  APIs in `node_modules/solid-js/CHEATSHEET.md`.
- Component tests fail on Solid diagnostics. Look up the `[CODE]` in
  `node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md` and fix its cause.
- To verify which computations rerun and why, use
  `node_modules/@solidjs/diagnostics/skills/agent-loops/SKILL.md`.
- When a `'use server'` function returns a template, see
  `node_modules/@solidjs/web/skills/server-components/SKILL.md` for server markup and client slots.

## Circles conventions

- Read props directly in JSX, memos or effect computations. Avoid destructuring them.
  Pass the current value as in `<Row item={item()} />`.
- Load page data with `createLoaded(getThing, () => [...])` over a `query()` from `src/data`.
  Key server lists with `<For keyed={(item) => item.uri}>` because each reload brings new objects.
- Forms use `formAction` with `useSubmissions`, and work before JavaScript has loaded.
- Validate inside the `'use server'` function. It is a public HTTP endpoint.
- Expected failures are answers (`respond(value, { status })`). Anything else becomes a generic
  error page, so details never reach the browser.
