# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY tsconfig.json .
COPY src ./src

# Build TypeScript
RUN npm run build

# Runtime stage
FROM node:20-alpine

WORKDIR /app

# Install dumb-init for proper signal handling
RUN apk add --no-cache dumb-init

# Copy built assets and dependencies from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package*.json ./

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

USER nodejs

# Healthcheck
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health > /dev/null || exit 1

# Environment variables (can be overridden)
ENV APP_ENV=production
ENV NODE_ENV=production
ENV LOG_LEVEL=info
ENV APP_NAME=solace-orchestrator
ENV APP_VERSION=0.1.0
ENV BUS_TYPE=local
ENV HTTP_PORT=3000
ENV COMMAND_TOPIC=orchestrator/command
ENV EVENT_TOPIC=orchestrator/event

# Expose application (for monitoring/logging, not directly for traffic)
EXPOSE 3000

# Use dumb-init to properly handle signals
ENTRYPOINT ["/usr/sbin/dumb-init", "--"]

# Start the application
CMD ["node", "/app/dist/index.js"]
