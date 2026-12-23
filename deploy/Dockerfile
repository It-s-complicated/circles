# A preview: the production build of the app, with its own PLC, PDS and seed.
# Those are development dependencies and TypeScript sources, so nothing is pruned.
FROM node:26-bookworm-slim
RUN npm install --global pnpm@12.30.1
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY lexicons ./lexicons
# Also generates src/lexicons.
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build && mkdir data && chown node:node data

USER node
ENV NODE_ENV=production
EXPOSE 3100 3101
CMD ["node", "network/preview.ts"]
