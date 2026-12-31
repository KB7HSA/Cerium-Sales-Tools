# ---- Build stage ----
FROM node@sha256:8f47899606d000b0704e992f927fe7335adcd0d6c98851600072fb6e14a13e60 AS build

ARG APP_URL=http://localhost
ARG AZURE_AD_CLIENT_ID
ARG AZURE_AD_TENANT_ID

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY angular.json tsconfig.json tsconfig.app.json .postcssrc.json ./
COPY deploy/write-frontend-env.mjs ./deploy/write-frontend-env.mjs
COPY src/ ./src/
COPY public/ ./public/

# Bake APP_URL + Azure AD settings into the Angular production environment
ENV APP_URL=${APP_URL}
ENV AZURE_AD_CLIENT_ID=${AZURE_AD_CLIENT_ID}
ENV AZURE_AD_TENANT_ID=${AZURE_AD_TENANT_ID}
RUN node deploy/write-frontend-env.mjs src/environments/environment.prod.ts

RUN npx ng build --configuration production

# ---- Serve stage ----
FROM nginx@sha256:b3c656d55d7ad751196f21b7fd2e8d4da9cb430e32f646adcf92441b72f82b14

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ng-tailadmin/browser /usr/share/nginx/html

EXPOSE 80
