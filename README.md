# Circles

Two implementations of a discussion app for exploring atproto Spaces, SolidJS 2 and Effect UI. Try the same feature in both, compare the code, and keep the differences that teach us something.

## Run both

Use Node 26 and pnpm 12.30.1. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

| App | Open |
| --- | --- |
| [SolidJS 2](apps/solid/README.md) | [127.0.0.1:3100](http://127.0.0.1:3100) |
| [Effect 4 + Effect UI](apps/effect/README.md) | [127.0.0.1:3200](http://127.0.0.1:3200) |

Both run on one [local network](packages/network/README.md): the same PDS, accounts and conversations. What you post in one app shows up in the other. Each keeps its own index and its own sign-in. The first start seeds the network. Later starts keep your changes. Stop everything with Ctrl+C.

Try **rngesus.test** with password **circles-dev** in either app. Open the private Back Room, copy its address, then open it signed out. Both apps should treat it as missing. [Everyone else you can be](packages/network/README.md#people).

## Workspace commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run both apps on one network |
| `pnpm dev:solid`, `pnpm dev:effect` | Run one app on that same network |
| `pnpm dev:isolated` | Run both apps, each on a network of its own |
| `pnpm dev:two` | Run both on a network with a [second PDS](packages/network/README.md#a-second-pds) |
| `pnpm dev:https` | Run both for other devices in the tailnet |
| `pnpm reset` | Delete all local networks, so the next start seeds a new one |
| `pnpm check` | Run format, lint and type checks, including the Effect rules probe |
| `pnpm test` | Run the test suites of both apps and `@circles/network`, plus the parity, interop and elsewhere tests on temporary networks |
| `pnpm test:parity` | Check that both apps show the same circles, comments and scores to the same person |
| `pnpm test:interop` | Use one circle through both apps, up to removing a member |
| `pnpm test:elsewhere` | Run both apps with a second PDS: people from elsewhere sign in, write and move, and it can be off or never answer |
| `pnpm test:rules` | Let several people use one circle through both apps in random ways, and check what each of them sees |
| `pnpm test:browser` | Try the production builds in a browser |
| `pnpm build` | Build both apps in their respective directories |
| `pnpm lexicons` | Regenerate all bindings from the [shared definitions](packages/lexicons/README.md) |

Use `pnpm --filter circles-solid test` or `pnpm --filter circles-effect test` to focus on one implementation. The [tests for both apps](tests/README.md) start their own apps and network, so they never touch your data.

## How the apps compare

- [Shared behavior and differences](docs/comparison.md) covers what you can do in each app and how they share data.
- [Solid and Effect](docs/solid-and-effect.md) compares how the two frameworks handle the same features.
- [What decentralized PDSes change](docs/decentralized-pds.md) explains how access and synchronization work across servers.
- The [Solid architecture](apps/solid/docs/architecture.md) and [Effect architecture](apps/effect/docs/architecture.md) describe each implementation.
