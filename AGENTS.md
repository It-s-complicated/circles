# Circles

This is a learning project with two independent implementations. Read the relevant app's AGENTS.md and architecture notes before changing its behavior.

- Share the protocol definitions and observable scenarios. Keep framework code, data access, rendering, tests and tooling idiomatic to each app.
- A feature can start in either app. Use [the comparison](docs/comparison.md) to distinguish existing differences from agreed behavior.
- Keep local development on the local PDS and PLC. Keep both data directories out of Git, Docker build contexts and dev server responses.
- Edit JSON under `packages/lexicons/definitions`, then run `pnpm lexicons` at the root. Effect commits generated files. Solid ignores them.
- Use the root workspace lockfile. Run `pnpm check`, `pnpm test` and `pnpm build` for workspace changes. With both apps running, `pnpm test:parity` checks the seeded private-circle scenario.
