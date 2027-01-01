# Circles

This is a learning project with two independent implementations. Read the relevant app's AGENTS.md and architecture notes before changing its behavior.

- Share the protocol definitions and observable scenarios. Keep framework code, data access, rendering, tests and tooling idiomatic to each app.
- A feature can start in either app. Use [the comparison](docs/comparison.md) to distinguish existing differences from agreed behavior, and [what decentralized PDSes change](docs/decentralized-pds.md) before you design something that reads or shares private circles.
- The [local network](packages/network/README.md) is shared: one PDS, PLC directory and seed. `pnpm dev:two` adds a second PDS, which both apps follow. Keep it plain TypeScript. Nothing may call the real atproto network. Keep `.data` out of Git, Docker build contexts and dev server responses.
- Edit JSON under `packages/lexicons/definitions`, then run `pnpm lexicons` at the root. Effect commits generated files. Solid ignores them.
- Use the root workspace lockfile. Run `pnpm check`, `pnpm test` and `pnpm build` for workspace changes. `pnpm test` includes the shared parity, interop and elsewhere tests in `tests`. When both apps should behave the same, cover it there. Run `pnpm test:rules` after changing who sees what, and `pnpm test:browser` after changing a page. [tests/README.md](tests/README.md) explains both.

## Code Review Rules

For read-only reviews and before marking a change ready, use
[evidence-review](.agents/skills/evidence-review/SKILL.md) for separate
correctness and simplicity passes. Read the relevant app instructions for each affected consumer, including both apps for shared behavior. Review observable parity, not identical framework code.

- **Forms and navigation:** Try Back, an account switch or a reassigned handle with the same circle key. Check that a draft can only be sent by its original account to its intended circle and thread. Inspect where any record actually lands. The URL and visibility can both stay the same while the destination changes.
- **Access and refresh:** Remove a member during a read or write. Inspect the pending response, not just the next request. Once access is refused, neither a late answer from before removal nor a failed refresh may bring private content back.
- **Discovery and indexing:** Try a move while the old PDS is still answering, an unrelated PDS that is down or hangs, and a restart mid-sync. Check that healthy accounts keep updating, an outage isn't mistaken for deletion and missing updates are recovered.
- **Privacy and logging:** Check response bodies, embedded page state, metadata and [production logs](tests/browser/logs.spec.ts), including refusals and failures. Look for private identifiers as well as text. Keep useful failure codes without logging requests or raw errors from private operations.
