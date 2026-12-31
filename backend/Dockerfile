# ---- Build stage ----
FROM node@sha256:8f47899606d000b0704e992f927fe7335adcd0d6c98851600072fb6e14a13e60 AS build

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# ---- Production stage ----
FROM node@sha256:8f47899606d000b0704e992f927fe7335adcd0d6c98851600072fb6e14a13e60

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
