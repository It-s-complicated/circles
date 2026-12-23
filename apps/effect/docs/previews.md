# Pull request previews

In the original standalone repository, every pull request against `main` gets its own copy of everything on Coolify: the production build, a PDS with Spaces and a PLC directory in one container, seeded when it starts. It is what `pnpm preview` runs.

| What    | Address                                                          |
| ------- | ---------------------------------------------------------------- |
| The app | `https://pr-<number>-circles-effect.homelab.einzelmensch.de`     |
| The PDS | `https://pr-<number>-circles-effect-pds.homelab.einzelmensch.de` |

After a deployment it takes about half a minute until everything is seeded. Until then Coolify shows "Site not available".

Sign in with a [seeded account](../README.md#who-you-can-be) or create one. The one-click switch isn't there, because it isn't in any build.

## Data

There is no volume. **Every deployment starts from the seed again**, so accounts and posts made in a preview last until the next push to its pull request. Restarting the container keeps them. A preview shares nothing with other previews, holds no real data and never contacts the real atproto network. It can't: requests to other hosts are refused in the process ([local/shortcuts.ts](../local/shortcuts.ts)), and the container resolves no outside names.

## Who can open one

The seeded password is public, so only the home network and the tailnet may connect. A Traefik IP allow list in [docker-compose.yaml](../docker-compose.yaml) covers both names. Everyone else gets a 403, and plain HTTP only redirects to HTTPS. Never publish a port or put a tunnel in front of a preview.

The allow list also refuses the container itself. The app and its PDS have to reach each other by their public names, for OAuth and DID documents, so `local/shortcuts.ts` sends those requests straight to where the two listen. Allowing Docker's address ranges instead would let in anything that comes through another container, such as a tunnel.

## Coolify

The settings below describe the original deployment. For this monorepo, use the repository root and `/apps/effect/docker-compose.yaml`. Configure a separate preview application before switching repositories.

Project **circles-effect**, application **circles-effect**. Everything that matters is in `Dockerfile` and `docker-compose.yaml`. What Coolify itself holds:

- Build pack Docker Compose, base branch `main`, previews on, automatic deployment of `main` off. Nothing runs outside of previews.
- Domains of the service `circles`: the app on port 3200, then the PDS on port 3201. The order matters, as the container gets both in one variable.
- Preview URL template `pr-{{pr_id}}-{{domain}}`. The names have one label below `homelab.einzelmensch.de`, which is what its wildcard certificate covers.
