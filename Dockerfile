FROM oven/bun:1-alpine AS backend
USER root
RUN apk upgrade --no-cache
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY apps/api apps/api
COPY apps/web apps/web
COPY packages packages
COPY services services
COPY scripts scripts
RUN bun scripts/redact-signal-logs.ts
RUN bun scripts/patch-whatsapp-status.ts
RUN bun scripts/patch-whatsapp-recovery.ts
RUN bun run build:web
COPY tests tests
COPY tsconfig.json ./
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["bun","run","start"]

