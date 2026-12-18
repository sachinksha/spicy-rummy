# The Node game server, serving the built web app too, as one container (for self-hosting; the hosted game runs on Cloudflare, apps/worker).
# Build:  podman build -t spicy-rummy .   (or docker build)
# Run:    podman run -p 8787:8787 -v rummy-data:/data spicy-rummy

# ---- build: install everything, typecheck and bundle the web app and the server ----
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/engine/package.json packages/engine/
COPY packages/bots/package.json packages/bots/
COPY packages/protocol/package.json packages/protocol/
RUN npm ci
COPY . .
# The commit being built, for analytics (podman build --build-arg BUILD_SHA=...).
ARG BUILD_SHA=dev
RUN BUILD_SHA=$BUILD_SHA npm run build && npm run build:server

# ---- run: the server as one file (apps/server/rolldown.config.ts) and the web build; no node_modules ----
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
# main.js uses import/export; this is what tells Node so.
COPY apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
# Runs as root: a new volume is usually owned by root, and the server writes its rooms there.
EXPOSE 8787
CMD ["node", "apps/server/dist/main.js"]
