# Node's current release line; the same one devenv.nix uses.
ARG NODE_IMAGE=node:26-slim

# Both build stages run on the machine's own architecture. What they produce is JavaScript, with no
# native binaries, so it is the same for every platform the final stage is built for.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS base
WORKDIR /app
# Node 26 no longer ships corepack. Keep in step with `devEngines` in package.json.
RUN npm install --global pnpm@12.9.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# What the server still imports from node_modules: the `dependencies`. Everything else is bundled
# into build/.
FROM base AS production-deps
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
# The build requires DATABASE_URL to be set (src/env.ts) but connects to nothing. This value exists
# for this command only: it is not in the final image, and the server reads the real one at start.
RUN DATABASE_URL=postgres://build.invalid/none pnpm build

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-deps /app/node_modules ./node_modules
COPY package.json ./
# static/ is already inside build/client.
COPY --from=build /app/build ./build
COPY drizzle ./drizzle
COPY data ./data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s \
	CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 3000}/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Exec form, so that Node is the process that receives SIGTERM.
CMD ["node", "build"]
