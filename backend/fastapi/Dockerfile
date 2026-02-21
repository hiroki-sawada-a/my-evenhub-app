# Build context: project root (../../)
# docker build -t voice-backend-fastapi -f backend/fastapi/Dockerfile .

FROM python:3.12-slim

WORKDIR /app

# Install Python dependencies
COPY backend/fastapi/requirements.txt ./backend/fastapi/
RUN pip install --no-cache-dir -r backend/fastapi/requirements.txt

# Copy backend source
COPY backend/fastapi/main.py ./backend/fastapi/

# Copy frontend files
COPY frontend/ ./frontend/

# Install frontend dependencies (SDK) - need Node.js
RUN apt-get update && apt-get install -y --no-install-recommends nodejs npm \
    && cd frontend && npm ci --production \
    && apt-get purge -y npm && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend/fastapi

EXPOSE 3000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "3000"]
