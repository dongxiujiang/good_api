# Stage 1: Build Vue 3 + Vite Web App
FROM node:20-slim AS web-builder
ARG GITHUB_SHA=""
ENV GITHUB_SHA=${GITHUB_SHA}
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# Stage 2: Production API + Web Host
FROM node:20-slim
ARG GITHUB_SHA=""
ENV GITHUB_SHA=${GITHUB_SHA}
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY scripts/ ./scripts/
COPY --from=web-builder /web/dist ./public
COPY bundled-apk/ ./bundled/
RUN node scripts/pack-ota.js /app/public /app/bundled

ENV NODE_ENV=production
ENV NODE_OPTIONS="--max-old-space-size=192"

EXPOSE 8080

CMD ["node", "server.js"]
