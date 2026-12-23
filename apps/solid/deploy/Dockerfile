# A preview: the production build of the app, with its own PLC, PDS and seed.
# Those are development dependencies and TypeScript sources, so nothing is pruned.
FROM node:26-bookworm-slim
RUN npm install --global pnpm@12.30.1
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/lexicons/definitions packages/lexicons/definitions
COPY packages/network/package.json packages/network/
COPY apps/solid/package.json apps/solid/
RUN pnpm install --frozen-lockfile

COPY packages/network packages/network
COPY apps/solid apps/solid
WORKDIR /app/apps/solid
RUN pnpm build && mkdir /app/.data && chown node:node /app/.data

USER node
ENV NODE_ENV=production
EXPOSE 3100 3101
CMD ["node", "../../packages/network/src/preview.ts", "solid"]
