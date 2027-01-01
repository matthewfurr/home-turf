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
# This stage runs on the build machine's architecture with install scripts off, so a native binary
# would be the wrong one, or missing, in an image built for another platform.
# A stage built for the target platform runs that platform's code, so .github/workflows/release.yml
# would then need an emulator (QEMU) again.
RUN found="$(find node_modules -name '*.node')"; if [ -n "$found" ]; then \
	echo "A production dependency ships a native binary. Install production-deps for the target \
platform (drop --platform=\$BUILDPLATFORM from this stage) before building: $found" >&2; exit 1; fi

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
# The build requires DATABASE_URL to be set (src/env.ts) but connects to nothing. This value exists
# for this command only: it is not in the final image, and the server reads the real one at start.
RUN DATABASE_URL=postgres://build.invalid/none pnpm build

FROM ${NODE_IMAGE}
# The app is GPL-3.0-only. The zone map's data file is not: it is Oregon State University's, on the
# terms named in static/geo/NOTICE.md, which the image carries as build/client/geo/NOTICE.md.
LABEL org.opencontainers.image.title="Home Turf" \
	org.opencontainers.image.description="Self-hosted yard care: tasks, calendar and soil temperature" \
	org.opencontainers.image.source="https://github.com/matthewfurr/home-turf" \
	org.opencontainers.image.licenses="GPL-3.0-only AND LicenseRef-PRISM-Oregon-State-University"
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-deps /app/node_modules ./node_modules
COPY package.json LICENSE ./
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
