FROM docker.io/library/node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY scripts/package.json scripts/
COPY web/package.json web/
RUN npm ci
COPY shared shared
COPY web web
RUN npm run build

FROM docker.io/library/node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY scripts/package.json scripts/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace server --workspace shared && npm cache clean --force
COPY shared/src shared/src
COPY server/src server/src
COPY scripts/make-index.ts scripts/
COPY LICENSE ./
COPY --from=web /app/web/dist web/dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://localhost:3000/api/status').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/src/index.ts"]
