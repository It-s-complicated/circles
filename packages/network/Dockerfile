# A pull request preview: both production builds on one PLC directory and PDS,
# seeded on start. See docs/previews.md. The network is TypeScript and made of
# development packages, so nothing is pruned.
FROM node:26-bookworm-slim
RUN npm install --global pnpm@12.30.1
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/lexicons/definitions packages/lexicons/definitions
COPY packages/network/package.json packages/network/
COPY apps/solid/package.json apps/solid/
COPY apps/effect/package.json apps/effect/
RUN pnpm install --frozen-lockfile

COPY packages/network packages/network
COPY apps apps
RUN pnpm build && mkdir .data && chown node:node .data

USER node
# Effect's server listens on loopback without it.
ENV HOST=0.0.0.0
EXPOSE 3100 3200 3301
CMD ["node", "packages/network/src/preview.ts"]
