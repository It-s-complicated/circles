# Development

Needs Node 26 and pnpm 12. After `pnpm install`, nothing below needs the internet.

```sh
pnpm dev          # http://127.0.0.1:3100
```

It runs on the [local network](../../../packages/network/README.md) that both apps share: a PDS with
[permissioned spaces][spaces] support and a PLC directory, seeded the first time. That page has the people,
the ports, the other setups and how to start over. This app's index is `.data/shared/solid.db` in the
repository root. Delete it to have it rebuilt from the PDS.

Tests use ports 3110 to 3149 and temporary directories, so they can run next to `pnpm dev`.

## Signing in

- Use the **development account switcher** in the page footer to jump between seeded people. It is only
  in development builds.
- The normal form goes through atproto OAuth at the local PDS. Use it at least once when you change
  anything about sign-in.
- Open `127.0.0.1`, not `localhost`: atproto OAuth only redirects local clients to loopback IPs, and
  the two don't share cookies. The app redirects `localhost` for you.

## From another device

Passkeys, OAuth and cookies need HTTPS on anything but this machine. `pnpm dev:https` at the repository root
serves both apps and the PDS over the tailnet for as long as it runs.

[spaces]: https://atproto.com/specs/permissioned-data
