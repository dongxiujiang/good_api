# Stage 1: Build Vue 3 + Vite Web App
FROM node:20-slim AS web-builder
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# Stage 2: Production API + Web Host
FROM node:20-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY --from=web-builder /web/dist ./public
COPY bundled-apk/ ./bundled/

ENV NODE_ENV=production
ENV NODE_OPTIONS="--max-old-space-size=192"

EXPOSE 8080

CMD ["node", "server.js"]
