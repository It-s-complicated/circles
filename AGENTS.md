# circles-effect

A place for communities ("circles") on atproto, public and private. One Node process with Effect 4 and Effect UI, SQLite as an index, and a PDS with Spaces as the place where records live.

## Commands

- `pnpm check`: format, lint and types. `pnpm check --fix` fixes what it can. Never use plain `vp check`, see [decisions](docs/decisions.md)
- `pnpm test`: tests. They start their own PLC directory and PDS on ports 3220 to 3237
- `pnpm lexicons`: regenerate `src/lexicons` from `lexicons`

Ports 3200 to 3249 are this project's. Nothing may call the real atproto network.

## Read first

- [Architecture](docs/architecture.md): data, access, sync, writes. Read it before touching `src/server`
- [Lexicons](docs/lexicons.md) and [Decisions](docs/decisions.md)
- Effect's own guides are installed: `node_modules/effect/ai-docs/src/**/index.md`. Look things up there instead of guessing, `effect/ui` is newer than your training data

## Rules

- **Private circles come first.** Every read on `Index` takes a `Visibility`, and only `Access` makes one. A new read path gets a line in `tests/access.test.ts` for owner, member, removed member, outsider and signed out. "Not allowed" and "doesn't exist" stay the same answer.
- Never build a record reference from request input. Look it up in the circle you're writing to.
- Structure follows Effect UI's guide: `domain/`, `server/`, `components/`, `pages/`. Import through `#` across top folders and relatively inside one.
- Prefer what the platform, Effect and the atproto SDKs already do. Explain exceptions in the [PR template](.github/pull_request_template.md).
- Test behaviour from the outside: HTTP requests in, responses and PDS records out.
