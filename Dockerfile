FROM node:24-bookworm-slim AS compile
WORKDIR /app/api
COPY api/package*.json ./
RUN npm ci --ignore-scripts
COPY api/tsconfig.json ./
COPY api/src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app/api
COPY --from=compile /app/api/dist ./dist
COPY --from=compile /app/api/node_modules ./node_modules
COPY api/package.json api/admin.mjs api/start-hosted.mjs ./
COPY api/migrations ./migrations
COPY client/build/web /app/client/build/web
COPY portal /app/portal
USER node
EXPOSE 3000
CMD ["node","start-hosted.mjs"]
