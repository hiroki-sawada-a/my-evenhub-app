# Build context: project root (../../)
# docker build -t voice-backend -f backend/node/Dockerfile .

# Stage 1: Build frontend
FROM node:20-slim AS frontend-build

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Production
FROM node:20-slim

WORKDIR /app

# Install backend dependencies
COPY backend/node/package*.json ./backend/node/
RUN cd backend/node && npm ci --production

# Copy backend source
COPY backend/node/server.js ./backend/node/

# Copy built frontend from stage 1
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

ENV NODE_ENV=production
WORKDIR /app/backend/node

EXPOSE 3000

CMD ["node", "server.js"]
