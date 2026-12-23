# Previews

**Replaced by the [shared previews](../../../docs/previews.md).** This describes the earlier container with only this app in it.

Coolify builds Solid and [Effect](../../effect/docs/previews.md) from the same monorepo pull request. Use the pull request number in both addresses.

- App: `https://pr-<number>-solid-circles.homelab.einzelmensch.de`
- Its PDS: `https://pr-<number>-solid-circles-pds.homelab.einzelmensch.de`

One container holds the production build, a PLC directory, a PDS and the index
([`preview.ts`](../../../packages/network/src/preview.ts)). It starts with the [seeded people](../../../packages/network/README.md#people)
and also lets you create an account. The development account switcher isn't in it, because it is a production build.

**A redeploy starts over.** Nothing is stored outside the container, so every push to the pull request brings back the
seed and removes accounts and posts made in the preview. A restart keeps them.

**Only the home network and the tailnet get in**, since the seeded password is public. The allowlist is a
label in [`compose.solid.yaml`](../../../compose.solid.yaml), and Coolify adds it to the routers it makes for both
domains. Never expose a preview through a public tunnel.

**Nothing is published to the real network.** [`local-only.ts`](../../../packages/network/src/local-only.ts) makes the Node processes refuse connections to
other machines, and the PDS has no crawler to announce itself to. The app and the PDS know each other by their
public addresses, and take the loopback port instead. This guards against our own mistakes, not against hostile
code: Docker itself lets the container out, so don't deploy pull requests from people you don't trust.

## How Coolify is set up

In the `circles` project, `circles-solid-pr` uses the GitHub app for `It-s-complicated/circles`, branch `main`, and the Docker Compose build pack with the repository root as the base directory.

| Setting              | Value                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Compose file         | `/compose.solid.yaml`                                                                                                                   |
| Domains of `circles` | `https://solid-circles.homelab.einzelmensch.de:3100`, then `https://solid-circles-pds.homelab.einzelmensch.de:3101` (the order matters) |
| Preview URL template | `pr-{{pr_id}}-{{domain}}`: one label, which is all the wildcard certificate covers                                                      |
| Preview deployments  | On                                                                                                                                      |
| Automatic deployment | Off: `main` itself isn't deployed                                                                                                       |

Run from the workspace root to check the container locally. Signing in needs the two HTTPS addresses:

```sh
docker build -f apps/solid/deploy/Dockerfile -t circles-preview .
docker run --rm --init -p 127.0.0.1:3140:3100 -e COOLIFY_URL=https://app.test,https://pds.test circles-preview
```
