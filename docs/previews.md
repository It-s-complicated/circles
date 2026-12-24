# Pull request previews

Every pull request against `main` gets one container with both production builds on one [local network](../packages/network/README.md). What you post in one app shows up in the other.

A push that only changes documentation, workflows or the shared tests doesn't start a deployment. An earlier preview keeps running with its data. A pull request with nothing else in it gets no preview, though the comment with the links still appears.

| What | Address |
| --- | --- |
| Solid | `https://pr-<number>-circles-solid-app.homelab.einzelmensch.de` |
| Effect | `https://pr-<number>-circles-effect-app.homelab.einzelmensch.de` |
| Their PDS | `https://pr-<number>-circles-pds.homelab.einzelmensch.de` |

A comment on the pull request links to both apps while it's open ([preview-links.yml](../.github/workflows/preview-links.yml)). Coolify's own comment says when they are ready, but only links to Solid.

A deployment is successful once both apps answer, about half a minute after the container starts. If the container keeps crashing, or they don't within two minutes, it fails, and the container's log says why. [compose.preview.yaml](../compose.preview.yaml) makes Coolify wait for that.

Sign in as `rngesus.test` with the password `circles-dev`, as [anyone else](../packages/network/README.md#people), or create an account. One account works in both apps, but each has its own sign-in. The one-click switch isn't there, because it isn't in any build.

## Build

The [Dockerfile](../packages/network/Dockerfile) installs everything to build the apps, then makes the image from the production dependencies and what was built. Pull requests with the same lockfile share the installed layers. The first build after 00:00 UTC takes longest, because Coolify's nightly cleanup deletes the build cache.

The seed is written during the build too. Later pushes reuse it until the network's code changes or the build cache is gone, and then the seeded accounts get new DIDs.

The preview from the last push answers until the build is done. Coolify removes it before it starts the new one, so the addresses answer 503 for about 20 seconds.

## Data

There is no volume. **Every deployment starts from the seed again**, so accounts and posts made in a preview last until the next push to its pull request. Restarting the container keeps them. Previews share nothing with each other.

## Limits

A preview gets at most 2 GB of memory and two cores. If it runs out of memory, Docker restarts it with its data. Nothing limits a build.

## Who can open one

The seeded password is public, so only the home network and the tailnet may connect. A Traefik IP allow list in [compose.preview.yaml](../compose.preview.yaml) covers all three names. Never publish a port or put a tunnel in front of a preview.

The allow list also refuses the container itself. The apps and the PDS have to reach each other by their public names, for OAuth and DID documents, so [local-only.ts](../packages/network/src/local-only.ts) sends those requests straight to the right port. Allowing Docker's address ranges instead would let in anything that comes through another container, such as a tunnel.

It also makes the Node processes refuse connections to other machines, and the container resolves no outside names. This guards against our own mistakes, not against hostile code, so don't deploy pull requests from people you don't trust.

## Coolify

In the `circles` project, `circles-pr` uses the GitHub app for `It-s-complicated/circles`.

| Setting | Value |
| --- | --- |
| Build pack | Docker Compose, with the repository root as the base directory |
| Compose file | `/compose.preview.yaml` |
| Domains of `circles`, in this order | `https://circles-solid-app.homelab.einzelmensch.de:3100`, `https://circles-effect-app.homelab.einzelmensch.de:3200`, `https://circles-pds.homelab.einzelmensch.de:3301` |
| Preview URL template | `pr-{{pr_id}}-{{domain}}`: one label, which is all the wildcard certificate covers |
| Preview deployments | On, for pull requests against `main` |
| Watch paths | `!docs/**`, `!**/*.md`, `!.github/**`, `!tests/**`, one per line |
| Automatic deployment | Off: `main` itself isn't deployed |
