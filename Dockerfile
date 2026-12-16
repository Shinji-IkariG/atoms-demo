FROM node:24-bookworm-slim AS base
ENV CI=true
WORKDIR /app
RUN npm install --global --no-audit --no-fund pnpm@10.34.10
COPY package.json pnpm-lock.yaml ./

FROM base AS deps
RUN --mount=type=cache,id=atoms-pnpm,target=/pnpm \
    pnpm install --store-dir=/pnpm --prod --ignore-scripts --frozen-lockfile

FROM base AS build
RUN --mount=type=cache,id=atoms-pnpm,target=/pnpm \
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
COPY server ./server
COPY shared ./shared
# A private archive may be unpacked with umask 077. Only application files need to
# be readable by the runtime user. Credentials remain separate runtime mounts.
RUN chmod -R a+rX server shared dist && chmod a+r package.json
USER node
EXPOSE 5173
CMD ["node", "server/main.ts"]
