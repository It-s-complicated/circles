# A preview: the production build of the app, with its own PLC, PDS and seed.
# Those are development dependencies and TypeScript sources, so nothing is pruned.
FROM node:26-bookworm-slim
RUN npm install --global pnpm@12.30.1
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/lexicons/definitions packages/lexicons/definitions
COPY apps/solid/package.json apps/solid/
RUN pnpm install --frozen-lockfile

COPY apps/solid apps/solid
WORKDIR /app/apps/solid
RUN pnpm build && mkdir data && chown node:node data

USER node
ENV NODE_ENV=production
EXPOSE 3100 3101
CMD ["node", "network/preview.ts"]
