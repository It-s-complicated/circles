# Circles

A place for group conversations on atproto, built with SolidJS 2. Read
[the architecture](docs/architecture.md) before touching anything that reads or
writes circles: **private circles must never leak**, not even that they exist.

## Commands from this app directory

- `pnpm dev` – everything on this machine: PLC, PDS, seed, app ([how](docs/development.md))
- `pnpm dev:reset` – the same, starting over from the seed
- `pnpm check` – format, lint (type-aware) and type check; `pnpm exec vp check --fix` fixes
- `pnpm test` – all tests
- `pnpm build` – production build into `dist/`
- `pnpm lexicons` – regenerate `src/lexicons` after changing the shared definitions
- `pnpm migrate:generate` – new migration after changing `src/server/db/schema.ts`

## Guides

- [Solid](.agents/solid.md)
- [Private circles](.agents/private-circles.md)
- [Lexicons](../../packages/lexicons/README.md)
- [Previews](docs/previews.md)

## Keep it simple

- Before coding, state the behavior needed today. Look for it in the platform, Solid, the
  router, the atproto packages, Valibot, Drizzle and the existing code first.
- Prefer a little code over a new dependency, and deleting code over configuring it.
- Test observable behavior. A rewrite that keeps the behavior should leave tests green.
- Fix the cause of a lint error or Solid diagnostic. A disable comment needs a reason.

## Pull requests

Use the [template](../../.github/pull_request_template.md), including "Simplicity exceptions".
Review every diff twice: for correctness, private-circle leaks first, and for simplicity.
