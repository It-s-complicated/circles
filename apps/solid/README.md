<img src="assets/icon.svg" width="64" height="64" alt="">

# Circles (Solid)

Group conversations on [atproto](https://atproto.com), built with SolidJS 2. Circles are public, or
private to their members.

## Run it

From `apps/solid` with Node 26 and pnpm 12

```sh
pnpm install
pnpm dev
```

Then open <http://127.0.0.1:3100>. This starts a PLC directory, a PDS and the app on this machine, and
seeds them the first time. See [development](docs/development.md).

See [preview configuration](docs/previews.md) for the original Coolify deployment.

## Seeded people

Sign in as `<name>.test` with the password `circles-dev`.

| Person      | Private circles                                                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **rngesus** | Yours. Owns Pocket Projects (public) and The Back Room (private). Member of Maple Street Supper Club, but not of The Velvet Kazoos |
| odessa      | Owns Maple Street Supper Club                                                                                                      |
| tobias      | Owns The Velvet Kazoos                                                                                                             |
| milo        | Member of Maple Street Supper Club and The Velvet Kazoos                                                                           |
| juno        | Member of Maple Street Supper Club and The Back Room                                                                               |
| wren        | Member of Maple Street Supper Club                                                                                                 |
| priya       | Member of The Velvet Kazoos and The Back Room                                                                                      |
| hal         | Member of The Velvet Kazoos and The Back Room                                                                                      |
| petra       | None: sign in as Petra to see what an outsider sees                                                                                |

The seed never posts or votes as rngesus. Everyone else, and everything they say, is made up.
