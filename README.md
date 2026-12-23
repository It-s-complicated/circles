# Circles

Two implementations of a discussion app for exploring atproto Spaces, SolidJS 2 and Effect UI. Try the same feature in both, compare the code, and keep the differences that teach us something.

## Run both

Use Node 26 and pnpm 12.30.1. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

| App | Open | PDS / PLC ports | Local data |
| --- | --- | --- | --- |
| [SolidJS 2](apps/solid/README.md) | [127.0.0.1:3100](http://127.0.0.1:3100) | 3101 / 3102 | `apps/solid/data/local` |
| [Effect 4 + Effect UI](apps/effect/README.md) | [127.0.0.1:3200](http://127.0.0.1:3200) | 3201 / 3202 | `apps/effect/.data` |

Both start with their own local network, accounts and conversations. The first run seeds each network. Later runs keep your changes. Stop both with Ctrl+C. Run `pnpm dev:solid` or `pnpm dev:effect` for one app.

Try **rngesus.test** with password **circles-dev** in either app. Open the private Back Room, copy its address, then open it signed out. Both apps should treat it as missing. Matching handles are separate accounts on separate networks. Posts and votes stay in the app where you made them.

## Workspace commands

| Command | What it does |
| --- | --- |
| `pnpm check` | Run both apps' format, lint and type checks, including the Effect rules probe |
| `pnpm test` | Run both test suites on temporary networks |
| `pnpm test:parity` | With both dev servers running, check a shared private-circle scenario against the seed |
| `pnpm build` | Build both apps in their respective directories |
| `pnpm lexicons` | Regenerate both apps' bindings from the [shared definitions](packages/lexicons/README.md) |

Use `pnpm --filter circles-solid test` or `pnpm --filter circles-effect test` to focus on one implementation. Each app's README covers its own scripts, accounts and reset options.

## Experiments

Start with the [behavior comparison](docs/comparison.md). For a new feature, describe one concrete scenario, try it in either framework, and record anything surprising. Add a shared test when we want both to keep the same behavior. The apps can progress independently.

- [Solid architecture](apps/solid/docs/architecture.md) and [Effect architecture](apps/effect/docs/architecture.md)
- [Solid preview](apps/solid/docs/previews.md) and [Effect preview](apps/effect/docs/previews.md) container settings. Coolify builds both apps for the same pull request. Each has a separate PDS and seed. Only the home network and tailnet can reach the previews.

## History

The initial import preserves the full ancestry of both preview branches, including their main branches. Solid came from [4c76f85](https://github.com/It-s-complicated/circles-solid/commit/4c76f85647c44724c46e7fc4ba3363b8a805d7b3) and Effect from [712a374](https://github.com/It-s-complicated/circles-effect/commit/712a374a7a5dfd0fe348959fcd4f6882dc194dc9). Use `git log --follow -- apps/effect/src/App.ts` to follow a file across the move.
