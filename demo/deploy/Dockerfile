ARG NODE_IMAGE=node:22.21.1-alpine

FROM ${NODE_IMAGE} AS builder

ARG PNPM_VERSION=12.14.0
ARG NPM_REGISTRY=https://registry.npmmirror.com

WORKDIR /app

RUN npm install -g pnpm@${PNPM_VERSION} --registry=${NPM_REGISTRY} \
    && pnpm config set registry ${NPM_REGISTRY}

# 先复制 workspace 元数据，让依赖安装层可以复用缓存。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages/base/package.json ./packages/base/
COPY packages/core/package.json ./packages/core/
COPY packages/server/package.json ./packages/server/
COPY packages/command/package.json ./packages/command/
COPY packages/web/package.json ./packages/web/
COPY skills/package.json ./skills/
COPY demo/package.json ./demo/
COPY demo/packages/core/package.json ./demo/packages/core/
COPY demo/packages/server/package.json ./demo/packages/server/
COPY demo/packages/command/package.json ./demo/packages/command/
COPY demo/packages/console/package.json ./demo/packages/console/

RUN --mount=type=cache,target=/root/.pnpm-store \
    pnpm install --frozen-lockfile

COPY . .

# 项目级构建图负责 common 源码依赖、server、OpenAPI、生成式 client 和 console。
RUN pnpm --dir demo run build \
    && test -f /app/demo/packages/server/output/index.js \
    && test -f /app/demo/packages/server/output/openapi.json \
    && test -f /app/demo/packages/command/output/index.js \
    && test -f /app/demo/packages/console/output/index.html

FROM ${NODE_IMAGE} AS runtime-deps

ARG PNPM_VERSION=12.14.0
ARG NPM_REGISTRY=https://registry.npmmirror.com

WORKDIR /app

RUN npm install -g pnpm@${PNPM_VERSION} --registry=${NPM_REGISTRY} \
    && pnpm config set registry ${NPM_REGISTRY}

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/base/package.json ./packages/base/
COPY packages/core/package.json ./packages/core/
COPY packages/server/package.json ./packages/server/
COPY packages/command/package.json ./packages/command/
COPY packages/web/package.json ./packages/web/
COPY skills/package.json ./skills/
COPY demo/package.json ./demo/
COPY demo/packages/core/package.json ./demo/packages/core/
COPY demo/packages/server/package.json ./demo/packages/server/
COPY demo/packages/command/package.json ./demo/packages/command/
COPY demo/packages/console/package.json ./demo/packages/console/

RUN --mount=type=cache,target=/root/.pnpm-store \
    pnpm install --prod --frozen-lockfile \
      --filter=demo-service... \
      --filter=@taicode/demo-command...

# common 包保持 workspace 依赖，运行镜像只复制导出实际使用的构建产物。
COPY --from=builder /app/packages/base/output ./packages/base/output
COPY --from=builder /app/packages/core/output ./packages/core/output
COPY --from=builder /app/packages/server/output ./packages/server/output
COPY --from=builder /app/packages/command/output ./packages/command/output
COPY --from=builder /app/demo/packages/core/output ./demo/packages/core/output
COPY --from=builder /app/demo/packages/server/output ./demo/packages/server/output
COPY --from=builder /app/demo/packages/command/output ./demo/packages/command/output

FROM ${NODE_IMAGE} AS production

WORKDIR /app

RUN apk add --no-cache nginx supervisor \
    && addgroup -g 1001 -S nodejs \
    && adduser -S nodejs -u 1001

ENV NODE_ENV=production \
    ENV=production \
    PORT=8080 \
    API_PORT=3100 \
    API_PREFIX=/api \
    RUN_MIGRATIONS=false

COPY --from=runtime-deps --chown=nodejs:nodejs /app /app
COPY --from=builder --chown=nodejs:nodejs /app/demo/packages/console/output /usr/share/nginx/html
COPY --chown=nodejs:nodejs demo/deploy/supervisord.conf /etc/supervisord.conf
COPY --chown=nodejs:nodejs demo/deploy/entrypoint.sh /app/entrypoint.sh

# CLI 只暴露镜像内的显式路径，不写 /usr/local/bin，也不修改 PATH。
RUN chmod +x /app/entrypoint.sh /app/demo/packages/command/output/index.js \
    && mkdir -p /app/bin \
    && ln -s /app/demo/packages/command/output/index.js /app/bin/demo \
    && sed -i 's/\r$//' /app/entrypoint.sh \
    && mkdir -p /var/lib/nginx /var/log/nginx /run/nginx \
    && chown -R nodejs:nodejs /var/lib/nginx /var/log/nginx /run/nginx /etc/nginx/http.d

USER nodejs

EXPOSE 8080

ENTRYPOINT ["/app/entrypoint.sh"]
