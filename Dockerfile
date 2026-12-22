# One image, one process: the Fastify server serves the API and the built React client.

# ---- build: compile the client and the server ---------------------------------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

COPY server/tsconfig.json server/
COPY server/src server/src
COPY client client
RUN npm run build

# ---- runtime: production dependencies of the server only ------------------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund && npm cache clean --force

COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist
# migrations run at startup from here
COPY server/drizzle server/drizzle

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

# node handles SIGTERM itself: workers stop, in-flight requests finish, the database pool closes
CMD ["node", "server/dist/index.js"]
