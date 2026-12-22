FROM node:26-alpine AS build
WORKDIR /app
RUN npm install --global pnpm@10.34.9 --ignore-scripts
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN pnpm run build && pnpm prune --prod --ignore-scripts

# The runtime is plain Alpine with only the node binary from the official image (same Alpine
# release), so npm, npx, corepack and the image's entrypoint script are not shipped.
FROM alpine:3.24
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
