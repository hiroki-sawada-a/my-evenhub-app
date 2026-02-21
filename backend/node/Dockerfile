# Build context: project root (../../)
# docker build -t voice-backend-node -f backend/node/Dockerfile .

FROM node:20-slim

WORKDIR /app

# Install backend dependencies
COPY backend/node/package*.json ./backend/node/
RUN cd backend/node && npm ci --production

# Copy backend source
COPY backend/node/server.js ./backend/node/

# Copy frontend files
COPY frontend/ ./frontend/

# Install frontend dependencies (SDK)
RUN cd frontend && npm ci --production

WORKDIR /app/backend/node

EXPOSE 3000

CMD ["node", "server.js"]
