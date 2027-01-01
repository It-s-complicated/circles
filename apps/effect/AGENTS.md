# Circles (Effect)

Read [the architecture](docs/architecture.md) before changing `src/server`. See [lexicons](docs/lexicons.md) and [decisions](docs/decisions.md) for implementation details.

- Every read on `Index` takes a `Visibility` created by `Access`. Keep unknown and forbidden responses indistinguishable. Cover the owner, a member, a removed member, an outsider and a signed-out visitor in `tests/access.test.ts`.
- Resolve record references inside the target circle before writing. Never construct them from request input.
- A component that throws disappears from the page. Cover new page content in `tests/pages.test.ts`. The content security policy blocks inline scripts and style attributes.
- Follow the installed Effect UI guides in `node_modules/effect/ai-docs`. Use `#` imports across top-level folders and relative imports within one.
- Use `pnpm check` so the Effect rules run. Use `pnpm check --fix` for automatic fixes.
