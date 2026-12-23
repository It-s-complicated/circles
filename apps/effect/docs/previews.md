# Pull request previews

**Replaced by the [shared previews](../../../docs/previews.md).** This describes the earlier container with only this app in it.

Each monorepo pull request against `main` gets an Effect preview alongside the [Solid preview](../../solid/docs/previews.md). The Effect container runs the production build, a PDS with Spaces and a PLC directory and seeds the PDS when it starts. [preview.ts](../../../packages/network/src/preview.ts) starts it.

| What    | Address                                                          |
| ------- | ---------------------------------------------------------------- |
| The app | `https://pr-<number>-effect-circles.homelab.einzelmensch.de`     |
| The PDS | `https://pr-<number>-effect-circles-pds.homelab.einzelmensch.de` |

After a deployment it takes about half a minute until everything is seeded. Until then Coolify shows "Site not available".

Sign in with a [seeded account](../../../packages/network/README.md#people) or create one. The one-click switch isn't there, because it isn't in any build.

## Data

There is no volume. **Every deployment starts from the seed again**, so accounts and posts made in a preview last until the next push to its pull request. Restarting the container keeps them. A preview shares nothing with other previews, holds no real data and never contacts the real atproto network. It can't: requests to other hosts are refused in the process ([local-only.ts](../../../packages/network/src/local-only.ts)), and the container resolves no outside names.

## Who can open one

The seeded password is public, so only the home network and the tailnet may connect. A Traefik IP allow list in [compose.effect.yaml](../../../compose.effect.yaml) covers both names. Everyone else gets a 403, and plain HTTP only redirects to HTTPS. Never publish a port or put a tunnel in front of a preview.

The allow list also refuses the container itself. The app and its PDS have to reach each other by their public names, for OAuth and DID documents, so `local-only.ts` sends those requests straight to where the two listen. Allowing Docker's address ranges instead would let in anything that comes through another container, such as a tunnel.

## Coolify

In the `circles` project, `circles-effect-pr` uses the GitHub app for `It-s-complicated/circles`. Use the repository root as the base directory and `/compose.effect.yaml` as the Compose file.

- Build pack Docker Compose, base branch `main`, previews on, automatic deployment of `main` off. Nothing runs outside of previews.
- For the service `circles`, set `https://effect-circles.homelab.einzelmensch.de:3200` first, then `https://effect-circles-pds.homelab.einzelmensch.de:3201`. The order matters, as the container gets both in one variable.
- Preview URL template `pr-{{pr_id}}-{{domain}}`. The names have one label below `homelab.einzelmensch.de`, which is what its wildcard certificate covers.
