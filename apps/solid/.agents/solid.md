# Solid

Solid 2 differs from 1.x and from React in ways that compile and then fail at runtime. Read
`node_modules/solid-js/skills/solid-2.0/SKILL.md` first, and look names up in
`node_modules/solid-js/CHEATSHEET.md`. Both match the installed version.

- Read props in JSX, memos or effect computations; never destructure them. Pass values, not
  accessors: `<Row item={item()} />`.
- Load page data with `createLoaded(getThing, () => [...])` over a `query()` from `src/data`.
  Lists of server data need `<For keyed={(item) => item.uri}>`: every reload brings new objects.
- Forms use `formAction` with `useSubmissions`, and work before JavaScript has loaded.
- Validate inside the `'use server'` function. It is a public HTTP endpoint.
- Expected failures are answers (`respond(value, { status })`). Anything else becomes a generic
  error page, so details never reach the browser.
- Component tests fail on Solid diagnostics. Look the `[CODE]` up in
  `node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md` and fix its cause.
