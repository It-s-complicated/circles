# A pull request preview: both production builds on one seeded PLC directory and
# PDS. See docs/previews.md.
FROM node:26-bookworm-slim AS workspace
# Coolify declares these two as build arguments after every FROM. They hold the
# preview's own addresses, so unless every stage empties them, no pull request
# can use the layers of another. The container gets the real values on start.
ENV COOLIFY_URL= COOLIFY_FQDN=
RUN npm install --global pnpm@12.30.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY packages/lexicons/definitions packages/lexicons/definitions
COPY packages/network/package.json packages/network/
COPY apps/solid/package.json apps/solid/
COPY apps/effect/package.json apps/effect/

FROM workspace AS build
ENV COOLIFY_URL= COOLIFY_FQDN=
RUN --mount=type=cache,id=pnpm,target=/pnpm pnpm install --frozen-lockfile --store-dir=/pnpm
COPY packages/network packages/network
COPY apps apps
# Both apps show it.
COPY docs/solid-and-effect.md docs/
RUN pnpm build

# Only what runs. Most of a build's time goes into storing this image.
FROM workspace AS runtime
ENV COOLIFY_URL= COOLIFY_FQDN=
RUN --mount=type=cache,id=pnpm,target=/pnpm pnpm install --prod --frozen-lockfile --store-dir=/pnpm
RUN mkdir .data && chown node:node .data
# With the bindings that a production install doesn't generate.
COPY --from=build /app/packages/network packages/network
COPY apps/solid/drizzle apps/solid/drizzle
COPY apps/effect/server.ts apps/effect/

# From here on it belongs to one pull request. Coolify's ARG comes after the
# empty ENV from above, so COOLIFY_URL has its value again.
FROM runtime
USER node
# While this runs, the preview before it still answers. Without an address, the
# container seeds when it starts.
RUN --network=none [ -z "$COOLIFY_URL" ] || node packages/network/src/preview.ts --seed-only
COPY --from=build /app/apps/solid/dist apps/solid/dist
COPY --from=build /app/apps/effect/dist apps/effect/dist
# Effect's server listens on loopback without it.
ENV HOST=0.0.0.0
EXPOSE 3100 3200 3301
CMD ["node", "packages/network/src/preview.ts"]
