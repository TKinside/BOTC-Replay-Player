FROM node:24-alpine AS builder
ARG NPM_REGISTRY=https://registry.npmmirror.com

WORKDIR /app
COPY package.json ./
RUN npm install --no-package-lock --no-audit --no-fund --registry="${NPM_REGISTRY}" && npm cache clean --force && rm -rf /root/.npm

COPY tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY server.ts ./
COPY server ./server
COPY api ./api
COPY scripts ./scripts
COPY browser-bridge ./browser-bridge

RUN npm run build && node browser-bridge/build.mjs && npm prune --omit=dev && rm -rf /root/.npm

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data \
    TRUST_PROXY=1

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/api ./api
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src/data ./src/data
COPY --from=builder /app/browser-bridge/dist ./browser-bridge/dist
COPY deploy/maintenance.html ./deploy/maintenance.html

RUN mkdir -p /app/data/uploads && chown -R node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.ts"]
