# Local network

One PLC directory, one PDS with Spaces and one seeded world, for both apps. A [second PDS](#a-second-pds) is optional. It never contacts the real atproto network. Plain TypeScript on purpose: neither app's framework belongs in here.

| File                                                                         | Holds                                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [world.ts](src/world.ts)                                                     | The people, circles and conversations. All made up                |
| [seed.ts](src/seed.ts)                                                       | Writes them through the PDS, as an app would                      |
| [network.ts](src/network.ts)                                                 | The PLC directory and the PDSes, with data that survives restarts |
| [local-only.ts](src/local-only.ts)                                           | Keeps a process on this machine. Loaded into the apps too         |
| [launch.ts](src/launch.ts)                                                   | Starts a network, seeds it and runs apps on it                    |
| [dev.ts](src/dev.ts), [preview.ts](src/preview.ts), [reset.ts](src/reset.ts) | `pnpm dev`, the preview container and `pnpm reset`                |

## People

Sign in as **`rngesus.test`** with the password **`circles-dev`**, or use any `<name>.test` below with the same password. In a PR preview, sign in separately to each app with the same account.

In development you can switch accounts without a password in the footer of Solid or on the sign-in page of Effect. Previews use production builds without the switcher.

| Person      | Role                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **rngesus** | Yours. Owns Pocket Projects and the private Back Room. Member of Maple Street Supper Club, but not of The Velvet Kazoos. The seed never posts or votes as rngesus |
| odessa      | Owns the private Maple Street Supper Club                                                                                                                         |
| milo        | Owns Slow Trains. In the Supper Club, The Velvet Kazoos and Surprise for Petra                                                                                    |
| juno        | Owns Night Sky Watchers. In the Supper Club and The Back Room. Can read Surprise for Petra without following it                                                   |
| tobias      | Owns Repair, Don't Replace and the private Velvet Kazoos                                                                                                          |
| wren        | Owns Tiny Balconies and the private Surprise for Petra. In the Supper Club                                                                                        |
| priya       | In The Velvet Kazoos and The Back Room                                                                                                                            |
| hal         | Owns Crumb & Crust. In The Velvet Kazoos, The Back Room and Surprise for Petra                                                                                    |
| petra       | In no private circle, and must not find out about the surprise. Sign in as Petra to see what an outsider sees                                                     |

## Setups

| Command, from the root              | App ports                  | PDS / PLC                   | Data                             |
| ----------------------------------- | -------------------------- | --------------------------- | -------------------------------- |
| `pnpm dev`                          | 3100 and 3200              | 3301 / 3302                 | `.data/shared`                   |
| `pnpm dev:solid`, `pnpm dev:effect` | One of them                | 3301 / 3302                 | `.data/shared`                   |
| `pnpm dev:isolated`                 | 3100 and 3200              | 3101 / 3102 and 3201 / 3202 | `.data/solid` and `.data/effect` |
| `pnpm dev:two`                      | 3100 and 3200              | 3301 and 3303 / 3302        | `.data/two`                      |
| `pnpm dev:https`                    | The same, over the tailnet | 3301 / 3302                 | `.data/shared-https`             |

Each app keeps its own index next to the network's data, so `rm .data/shared/solid.db` makes Solid rebuild its own from the PDS. That also signs you out there.

`pnpm dev:https` serves the apps at `https://<machine>.<tailnet>.ts.net:13100` and `:13200`, for devices in your tailnet only. It needs `dev-https` on this machine. Accounts remember their PDS's address, so it has a network of its own. Never put it behind a public tunnel: the seeded password is public.

Tests use ports 3110 to 3149, 3220 to 3249, 3290 to 3297 and 3310 to 3352 with temporary directories, so they can run next to `pnpm dev`.

## A second PDS

`pnpm dev:two` starts another PDS next to the first one, to see what the apps do with people from elsewhere. It has data of its own, and works on this machine only. Everyone from above still lives on the first PDS. These two live on the second one, with the same password:

| Person             | Role                                                                              |
| ------------------ | --------------------------------------------------------------------------------- |
| **zoe**.elsewhere  | Owns the private Long Way Round. In the private Borrowed Tent, which rngesus owns |
| **ines**.elsewhere | Owns the public Windowsill Weather, where people from both PDSes write            |

Both apps follow both PDSes and include Zoe and Ines in the development account switcher.

rngesus and milo are in The Long Way Round. An app may not list it for rngesus, because nobody tells it about the invitation. Its address works: [in Solid](http://127.0.0.1:3100/c/zoe.elsewhere/!3n4hk6d4t23fl) and [in Effect](http://127.0.0.1:3200/c/zoe.elsewhere/3n4hk6d4t23fl).

Both PDSes find the names of both. Real ones ask DNS, which is off here, so [network.ts](src/network.ts) looks in both instead. The names can't end in `.test`, because a PDS takes every name with its own ending for one of its accounts and doesn't ask anyone else.

In a test, `network.second.stop()` turns the second PDS off and `start()` turns it on again. [second-pds.test.ts](tests/second-pds.test.ts) checks what works between the two without the apps.

## Changing the seed

Add circles to [world.ts](src/world.ts) and start again. Circles that aren't there yet get added. The ones that are stay as they are, with everything people changed in them, so editing one needs `pnpm reset`. That deletes `.data`, including accounts you made.

A circle's group record is written last. As long as it's missing, nobody has seen the circle, and the next start completes it.

Record keys and votes are derived from the circle's name, so they come out the same everywhere. DIDs don't: every new network has other ones.

## Staying local

`local-only.ts` refuses connections to other machines, switches DNS off and makes the PLC and PDS listen on loopback only. Behind an HTTPS proxy it sends requests for the public names of the apps and the PDS straight to their ports. To see for yourself, run `unshare --net sh -c 'ip link set lo up && pnpm dev'`.

The PDS logs requests if you set `LOG_ENABLED=1`. Those logs name private circles, so don't share them.
