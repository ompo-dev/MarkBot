FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY apps/web apps/web
COPY services/dashboard-page.ts services/dashboard-page.ts
COPY scripts/build-web.ts scripts/build-web.ts
RUN bun run build:web
FROM nginx:alpine
RUN apk upgrade --no-cache
COPY --from=build /app/apps/web/dist/ /usr/share/nginx/html/
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80

