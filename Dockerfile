# Stage 1: Build React Frontend (Vite + Tailwind + Rollup WASM)
FROM node:20-bookworm-slim AS client-builder
WORKDIR /app/client
COPY client/package.json client/package-lock.json* ./
RUN npm install
COPY client/ ./
RUN npm run build

# Stage 2: Production Server (Express API + Static Client + SQL AutoMigrate)
FROM node:20-bookworm-slim
WORKDIR /app/server

ENV NODE_ENV=production
ENV PORT=5050

COPY server/package.json server/package-lock.json* ./
RUN npm install --omit=dev

COPY server/ ./
COPY database/ /app/database/
COPY --from=client-builder /app/client/dist /app/client/dist

RUN mkdir -p /app/server/storage/attachments /app/server/backups

EXPOSE 5050
CMD ["node", "src/index.js"]
