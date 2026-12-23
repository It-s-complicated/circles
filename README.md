<img src="assets/icon.svg" width="64" height="64" alt="">

# circles-effect

A place for communities on [atproto](https://atproto.com). A circle is public, and anyone can read and join it, or private, and nobody but its members can find out that it exists. What people write lives in their own repos: public ones on their PDS, private ones in an atproto [Space](https://atproto.com/blog/spaces) the owner controls.

Built with [Effect 4](https://effect.website) and Effect UI. Everything runs on your machine, including the PDS.

## Run it

You need Node 26 and pnpm.

```sh
pnpm install
pnpm dev
```

Open <http://127.0.0.1:3200>. The first start also creates the people and circles below. After installing, it works without internet and never contacts the real atproto network.

| Port | What                                       |
| ---- | ------------------------------------------ |
| 3200 | The app                                    |
| 3201 | The PDS, with its sign-in and sign-up page |
| 3202 | The PLC directory                          |

Use `127.0.0.1` for the app and `localhost` for the PDS. OAuth's rules for local apps ask for that, and the app redirects you if you get it wrong.

## Who you can be

Everyone's password is `circles-dev`. In development, the sign-in page also has a button for each of them. It is left out of every build.

| Account        |                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------- |
| `rngesus.test` | **Yours.** Owns Tiny Tools (public) and Back Room (private), and is a member of Allotment 14 |
| `mara.test`    | Owns Balcony Harvest and Allotment 14 (private), and is in Back Room                         |
| `theo.test`    | Owns Slow Bikes, and is in Allotment 14 and Surprise for Imke                                |
| `imke.test`    | Owns Night Sky Log, and must not find out about the surprise                                 |
| `wren.test`    | Owns Crumb & Crust and Surprise for Imke (private)                                           |
| `jonas.test`   | In Surprise for Imke and Back Room                                                           |
| `priya.test`   | In Allotment 14                                                                              |
| `otis.test`    | In no private circle                                                                         |
| `lena.test`    | In no private circle, and joined only one public one                                         |

Or choose **Create account** on the sign-in page. It opens the PDS's own form and brings you back signed in. No invite code is needed and no mail is sent, so any made-up address will do.

To see what privacy means here, open Back Room as `rngesus`, copy the address, and open it as `imke` or signed out.

## Your data

Everything is in `.data`. Accounts and posts you make survive restarts.

- `pnpm seed`, while `pnpm dev` runs, adds seeded circles that are missing. It never changes or removes anything, so circles you left and votes you took back stay that way.
- `pnpm reset` deletes `.data`, including accounts you made. Stop `pnpm dev` first.

## From another device

`pnpm dev:https` runs the app at `https://<machine>.<tailnet>.ts.net:13200` and the PDS at port 13201, for devices in your tailnet only. It uses [dev-https](/root/.agents/skills/dev-https/SKILL.md) and has its own data in `.data/https`, because an account's address is fixed when it's made.

The machine has to know its own tailnet name, as the app and the PDS call each other by it. If `getent hosts <machine>.<tailnet>.ts.net` prints nothing, add the name with the address from `tailscale ip -4` to `/etc/hosts`.

## Commands

| Command            |                                                                        |
| ------------------ | ---------------------------------------------------------------------- |
| `pnpm check`       | Format, lint (with Effect's type-aware rules) and types. `--fix` fixes |
| `pnpm check:rules` | Proves that the Effect rules really run                                |
| `pnpm test`        | Tests against a real PLC directory and PDS                             |
| `pnpm build`       | Production build in `dist`                                             |
| `pnpm start`       | Runs the build. Needs `PDS_URL` and `PLC_URL`                          |
| `pnpm preview`     | The build with a local, seeded network, like the pull request previews |

## Read on

[Architecture](docs/architecture.md), above all how access to private circles works, [lexicons](docs/lexicons.md) and [decisions](docs/decisions.md).

Created in [T3 Code](https://t3.codes).
