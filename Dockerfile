# Stage 1: Install dependencies
FROM oven/bun:1.2-alpine AS deps
WORKDIR /app
COPY package.json bun.lock* ./
COPY web/package.json web/
COPY discord-bot/package.json discord-bot/
RUN bun install --frozen-lockfile

# Stage 2: Build web frontend
FROM deps AS web-build
WORKDIR /app
COPY web/ web/
RUN cd web && bun run build

# Stage 3: Production image
FROM oven/bun:1.2-alpine AS runner
WORKDIR /app

# Copy root deps
COPY package.json bun.lock* ./
COPY web/package.json web/
COPY discord-bot/package.json discord-bot/
RUN bun install --production --frozen-lockfile

# Copy source code
COPY src/ src/
COPY agents/ agents/
COPY drizzle/ drizzle/
COPY drizzle.config.ts tsconfig.json ./

# Copy built web frontend
COPY --from=web-build /app/web/dist web/dist/

EXPOSE 3000

CMD ["bun", "run", "src/index.ts"]
