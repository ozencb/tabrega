# The full image has the compiler that better-sqlite3 needs on some platforms. The slim one runs the result.
FROM docker.io/library/node:24 AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY scripts/package.json scripts/
COPY web/package.json web/

FROM base AS web
RUN npm ci --ignore-scripts
COPY shared shared
COPY scripts/get-jam-sounds.ts scripts/
COPY web web
RUN npm run build

FROM base AS modules
RUN npm ci --omit=dev --workspace server --workspace shared

FROM docker.io/library/node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=3000
COPY package.json LICENSE ./
COPY --from=modules /app/node_modules node_modules
COPY shared/package.json shared/
COPY shared/src shared/src
COPY server/package.json server/
COPY server/src server/src
COPY --from=web /app/web/dist web/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://localhost:3000/api/status').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/src/index.ts"]
