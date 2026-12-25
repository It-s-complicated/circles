<img src="assets/icon.svg" width="64" height="64" alt="">

# circles-effect

A place for communities on [atproto](https://atproto.com). A circle is public, and anyone can read and follow it, or private, and nobody but its members can find out that it exists. What people write lives in their own repos: public ones on their PDS, private ones in an atproto [Space](https://atproto.com/blog/spaces) the owner controls.

Built with [Effect 4](https://effect.website) and Effect UI. Everything runs on your machine, including the PDS.

## Run it

Run these commands from `apps/effect` with Node 26 and pnpm.

```sh
pnpm install
pnpm dev
```

Open <http://127.0.0.1:3200>. This starts the [local network](../../packages/network/README.md) and the app, and seeds it the first time. After installing, it works without internet and never contacts the real atproto network. Run `pnpm dev` at the repository root for both apps.

Use `127.0.0.1` for the app and `localhost` for the PDS. OAuth's rules for local apps ask for that, and the app redirects you if you get it wrong.

## Who you can be

Sign in as `rngesus.test` with the password `circles-dev`, or as [anyone else](../../packages/network/README.md#people). In development, the sign-in page also has a button for each of them. It is left out of every build.

Or choose **Create account** on the sign-in page. It opens the PDS's own form and brings you back signed in. No invite code is needed and no mail is sent, so any made-up address will do.

To see what privacy means here, open The Back Room as `rngesus`, copy the address, and open it as `petra` or signed out.

## Your data

Accounts and posts live on the network that both apps share, in `.data/shared` at the repository root. This app's index is `effect.db` in there. Delete it to have it rebuilt from the PDS. `pnpm reset` at the root deletes everything, including accounts you made.

For other devices in your tailnet, run `pnpm dev:https` at the root.

## Commands

| Command            |                                                                             |
| ------------------ | --------------------------------------------------------------------------- |
| `pnpm check`       | Format, lint (with Effect's type-aware rules) and types. `--fix` fixes      |
| `pnpm check:rules` | Proves that the Effect rules really run                                     |
| `pnpm test`        | Tests against a real PLC directory and PDS                                  |
| `pnpm build`       | Production build in `dist`                                                  |
| `pnpm start`       | Runs the build. Needs `PDS_URL` and `PLC_URL`. `OTHER_PDS_URLS` is optional |
| `pnpm preview`     | The build with a local, seeded network, like the pull request previews      |

## Read on

[Architecture](docs/architecture.md), above all how access to private circles works, [lexicons](docs/lexicons.md), [pull request previews](../../docs/previews.md) and [decisions](docs/decisions.md).

Created in [T3 Code](https://t3.codes).
