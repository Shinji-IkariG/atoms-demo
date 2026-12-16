# FROM defaults to TARGETPLATFORM for production dependencies and runtime.
FROM node:24-bookworm-slim AS deps
ENV CI=true
WORKDIR /app
RUN npm install --global --no-audit --no-fund pnpm@10.34.10
COPY package.json pnpm-lock.yaml ./

ARG TARGETPLATFORM
RUN --mount=type=cache,id=atoms-pnpm-prod-${TARGETPLATFORM},target=/pnpm \
    pnpm install --store-dir=/pnpm --prod --ignore-scripts --frozen-lockfile

FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS build
ENV CI=true
WORKDIR /app
RUN npm install --global --no-audit --no-fund pnpm@10.34.10
COPY package.json pnpm-lock.yaml ./
ARG BUILDPLATFORM
RUN --mount=type=cache,id=atoms-pnpm-build-${BUILDPLATFORM},target=/pnpm \
    pnpm install --store-dir=/pnpm --ignore-scripts --frozen-lockfile
COPY vite.config.ts tsconfig.json ./
COPY web ./web
COPY shared ./shared
RUN pnpm exec vite build

FROM node:24-bookworm-slim AS web
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY --chmod=0644 LICENSE ./LICENSE
COPY server ./server
COPY shared ./shared
# A private archive may be unpacked with umask 077. Only application files need to
# be readable by the runtime user. Credentials remain separate runtime mounts.
RUN chmod -R a+rX server shared dist && chmod a+r package.json
ARG VERSION
ARG VCS_REF
ARG BUILD_DATE
LABEL org.opencontainers.image.title="Atoms Demo" \
      org.opencontainers.image.description="Generate, preview and edit web apps from natural language prompts." \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/Shinji-IkariG/atoms-demo" \
      org.opencontainers.image.url="https://github.com/Shinji-IkariG/atoms-demo" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}"
USER node
EXPOSE 5173
CMD ["node", "server/main.ts"]
