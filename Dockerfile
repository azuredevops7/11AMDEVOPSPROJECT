# Build native dependencies such as better-sqlite3 in a compiler-enabled stage.
FROM node:22-bookworm-slim AS dependencies

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Keep the final image small by leaving compilers out of the runtime stage.
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    API_SERVICE=all \
    DATABASE_PATH=/app/data/shopeasy.db

WORKDIR /app

COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node server.js db.js seed.js schema.sql index.html ./

RUN mkdir -p /app/data && chown node:node /app/data

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]

FROM runtime AS auth
ENV API_SERVICE=auth

FROM runtime AS products
ENV API_SERVICE=products

FROM runtime AS cart-orders
ENV API_SERVICE=cart-orders

FROM runtime AS admin
ENV API_SERVICE=admin

FROM nginx:alpine AS gateway
COPY ./nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /usr/share/nginx/html/index.html
EXPOSE 80
