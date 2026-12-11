# The game server, serving the built web app too: one container for online play (Fly.io, see fly.toml).
# Build:  podman build -t spicy-rummy .   (or docker build)
# Run:    podman run -p 8787:8787 -v rummy-data:/data spicy-rummy

# ---- build: install everything, typecheck and bundle the web app ----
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
# The commit being built, for analytics (CI passes it: flyctl deploy --build-arg BUILD_SHA=...).
ARG BUILD_SHA=dev
RUN BUILD_SHA=$BUILD_SHA npm run build

# ---- run: production dependencies, the TypeScript sources Node runs directly, and the web build ----
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/engine/package.json packages/engine/
COPY packages/bots/package.json packages/bots/
COPY packages/protocol/package.json packages/protocol/
RUN npm ci --omit=dev && npm cache clean --force
COPY packages/engine/src packages/engine/src
COPY packages/bots/src packages/bots/src
COPY packages/protocol/src packages/protocol/src
COPY apps/server/src apps/server/src
COPY --from=build /app/apps/web/dist apps/web/dist
# Runs as root: a new Fly volume is owned by root, and the server writes its rooms there.
EXPOSE 8787
CMD ["node", "apps/server/src/main.ts"]
