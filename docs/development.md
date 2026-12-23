# Development

Needs Node 26 and pnpm 12. After `pnpm install`, nothing below needs the internet.

```sh
pnpm dev          # http://127.0.0.1:3100
pnpm dev:reset    # the same, starting over from the seed
```

`pnpm dev` starts these, seeds them the first time, and stops them all on Ctrl+C:

| Port | What                                                 |
| ---- | ---------------------------------------------------- |
| 3100 | The app, with its index                              |
| 3101 | A PDS with [permissioned spaces][spaces] support     |
| 3102 | A PLC directory, which stands in for `plc.directory` |

Everything is stored in `data/local`: accounts, repos, the PLC log and the index. The seeded people
and their password are in the [README](../README.md#seeded-people). `pnpm dev:seed` starts the
same, and adds missing seed data first. It never changes or deletes what is there: only
`pnpm dev:reset` removes accounts and content.

Tests use ports 3110 to 3149 and temporary directories, so they can run next to `pnpm dev`.

## Signing in

- Use the **development account switcher** in the page footer to jump between seeded people. It is only
  in development builds.
- The normal form goes through atproto OAuth at the local PDS. Use it at least once when you change
  anything about sign-in.
- Open `127.0.0.1`, not `localhost`: atproto OAuth only redirects local clients to loopback IPs, and
  the two don't share cookies. The app redirects `localhost` for you.

## From another device

Passkeys, OAuth and cookies need HTTPS on anything but this machine. On this host, `dev-https` serves
the app and the PDS over the tailnet for as long as it runs:

```sh
dev-https --port 3100 --map 3101:13101 -- pnpm dev
```

It prints the address, `https://<machine>.<tailnet>.ts.net:13100`. Both ports are needed, because the
browser signs in at the PDS. Accounts store the address of their PDS, so this uses its own network
in `data/shared`. Never expose it through a public tunnel: the seeded password is public.

## Everything stays local

`network/start.ts` runs `@atproto/dev-env` with a PLC directory and secrets that survive restarts, no
crawler to announce the PDS to, and handles that only resolve to accounts on this PDS.
`network/local-only.ts` runs before everything else, in the app too, and refuses connections to anything but
this machine. In development, the PLC and PDS also listen on loopback only.

The PDS logs requests if you set `LOG_ENABLED=1`. Those logs name private circles, so don't share them.

To see for yourself, start it without a network:

```sh
unshare --net sh -c 'ip link set lo up && pnpm dev'
```

[spaces]: https://atproto.com/specs/permissioned-data
