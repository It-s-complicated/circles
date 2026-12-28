# Circles

This is a learning project with two independent implementations. Read the relevant app's AGENTS.md and architecture notes before changing its behavior.

- Share the protocol definitions and observable scenarios. Keep framework code, data access, rendering, tests and tooling idiomatic to each app.
- A feature can start in either app. Use [the comparison](docs/comparison.md) to distinguish existing differences from agreed behavior, and [what decentralized PDSes change](docs/decentralized-pds.md) before you design something that reads or shares private circles.
- The [local network](packages/network/README.md) is shared: one PDS, PLC directory and seed. `pnpm dev:two` adds a second PDS, which both apps follow. Keep it plain TypeScript. Nothing may call the real atproto network. Keep `.data` out of Git, Docker build contexts and dev server responses.
- Edit JSON under `packages/lexicons/definitions`, then run `pnpm lexicons` at the root. Effect commits generated files. Solid ignores them.
- Use the root workspace lockfile. Run `pnpm check`, `pnpm test` and `pnpm build` for workspace changes. `pnpm test` includes the shared parity and interop tests in `tests`. When both apps should behave the same, cover it there. Run `pnpm test:rules` after changing who sees what, and `pnpm test:browser` after changing a page. [tests/README.md](tests/README.md) explains both.

## Code Review Rules

For read-only reviews and before marking a change ready, use
[evidence-review](.agents/skills/evidence-review/SKILL.md) for separate
correctness and simplicity passes. Read the relevant app instructions for each affected consumer, including both apps for shared behavior. Check that drafts stay bound to the intended circle across identity or visibility changes. Review observable parity, not identical framework code.
