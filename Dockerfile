# A pull request preview: the production build with its own PLC directory and
# PDS, seeded on start. See docs/previews.md.
FROM node:26-slim
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
ENV HOST=0.0.0.0
EXPOSE 3200 3201
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3200/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Coolify names the public addresses of the app and the PDS, in that order.
CMD ["sh", "-c", "(node allowlist-check.mjs &) ; PUBLIC_URL=${COOLIFY_URL%,*} PDS_PUBLIC_URL=${COOLIFY_URL#*,} exec node local/main.ts --built"]
