# ---- Build stage ----
FROM node:20-alpine AS build

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# ---- Production stage ----
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist

# Writable store for admin-managed DB connection profiles (mount a volume here)
RUN mkdir -p /app/data && chown node:node /app/data
ENV CONNECTION_SETTINGS_DIR=/app/data

EXPOSE 3000

USER node

CMD ["node", "dist/server.js"]
