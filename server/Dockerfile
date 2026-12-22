# Dockerfile — how Fly.io (or any Docker host) builds the SAERG analytics server.
#
# The database is NOT inside this image: it lives on a persistent volume
# mounted at /data (see fly.toml), so it survives restarts and redeploys.

FROM node:22-bookworm-slim

# better-sqlite3 normally downloads a ready-made binary. These tools let it
# compile from source instead if no ready-made one matches.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

ENV NODE_ENV=production
ENV PORT=8080
ENV DB_PATH=/data/saerg.db
EXPOSE 8080

CMD ["node", "src/server.js"]
