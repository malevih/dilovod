# syntax=docker/dockerfile:1
# dilovod web: the React build served by Caddy, which also does HTTPS and passes
# /api to the API container. Build: docker build -t dilovod-web frontend

FROM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM caddy:2.10-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
COPY cert /srv-cert
