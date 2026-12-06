# syntax=docker/dockerfile:1.6
#
# Containerized manual-test harness for room-client-node. Serves the
# `join` protocol + a tiny two-tab test page so you can verify the
# bootstrap, passphrase storage, locked-screen, and room-deleted
# behaviors against a real Socket.IO server.
#
#   docker run --rm -p 4102:4102 ghcr.io/jgruber/room-client-node:latest

FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY browser ./browser
COPY test-client ./test-client

ENV PORT=4102
EXPOSE 4102
USER node
CMD ["node", "test-client/server.js"]
