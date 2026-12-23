# Both stages name the same Alpine release: the runtime stage copies this stage's node binary,
# which must run against the same musl and libstdc++. Images are pinned by digest; Dependabot bumps
# tags and digests together (docker group).
FROM node:26-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app
# pnpm comes from tools/pnpm with `npm ci`, so its tarball is checked against the lockfile hash.
COPY tools/pnpm ./tools/pnpm
RUN npm ci --prefix tools/pnpm --ignore-scripts --no-audit --no-fund
ENV PATH="/app/tools/pnpm/node_modules/.bin:$PATH"
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN pnpm run build && pnpm prune --prod --ignore-scripts
# The runtime needs only JavaScript: drop type declarations, source maps and the dependencies'
# READMEs and changelogs (about 10 MB). License and notice files stay.
RUN find node_modules -type f \( -name "*.d.ts" -o -name "*.d.mts" -o -name "*.d.cts" -o -name "*.map" \
      -o \( -iname "*.md" ! -iname "licen*" ! -iname "notice*" \) \) -delete

# The runtime is plain Alpine with only the node binary from the build stage, so npm, npx,
# corepack and the official image's entrypoint script are not shipped.
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
LABEL org.opencontainers.image.source="https://github.com/ramazansancar/webmaster-gateway" \
      org.opencontainers.image.description="Self-hosted gateway for search engine webmaster tools with REST, CLI and MCP interfaces" \
      org.opencontainers.image.licenses="MIT"
RUN apk add --no-cache libstdc++ libatomic \
 && addgroup -g 1000 node \
 && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=build /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node LICENSE ./
USER node
EXPOSE 8787
CMD ["node", "dist/src/http-main.js"]
