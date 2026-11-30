# Stage 1: Build Frontend with Vite/React
FROM node:18-slim AS frontend-build
WORKDIR /frontend

# Copy frontend dependencies
COPY frontend/package*.json ./
RUN npm install

# Copy all frontend files
COPY frontend ./
# Shared public-play-page catalog (imported by the frontend as ../../../shared/playCatalog.json)
COPY shared /shared

# "Challenge a friend" links on /play (web only). Off unless built with --build-arg VITE_CHALLENGE_LINKS=1.
ARG VITE_CHALLENGE_LINKS=0
ENV VITE_CHALLENGE_LINKS=$VITE_CHALLENGE_LINKS

# Build the frontend
RUN npm run build

# Stage 2: Backend + Redis + Serve Frontend
FROM node:18-slim AS backend
WORKDIR /backend

# Install system dependencies including Redis
RUN apt-get update && apt-get install -y \
    libc6 \
    libstdc++6 \
    redis-server \
    supervisor \
    && rm -rf /var/lib/apt/lists/*

# Copy backend dependencies & install
COPY backend/package*.json ./
# npm ci: the committed lockfile pins the exact tree that runs on Node 18 (a fresh `npm install` pulls a supabase-js that needs Node 22 and crash-loops).
RUN npm ci

# Copy backend source code
COPY backend ./
# Shared public-play-page catalog (read by services/playPages.js at ../../shared/playCatalog.json)
COPY shared /shared

# Create public folder and copy the frontend build
RUN mkdir -p public
COPY --from=frontend-build /frontend/dist public/

# Copy .well-known files for deep linking
COPY --from=frontend-build /frontend/public/.well-known public/.well-known/
COPY --from=frontend-build /frontend/public/app-ads.txt public/app-ads.txt

# Copy local model into container
COPY local_all-MiniLM-L6-v2 /backend/model-cache/Xenova/all-MiniLM-L6-v2
COPY local_all-MiniLM-L6-v2 /backend/node_modules/@xenova/transformers/models/Xenova/all-MiniLM-L6-v2

# Set environment variables
# Secrets (DEEPSEEK_API_KEY, PIXABAY_API_KEY, UNSPLASH_ACCESS_KEY, REPLICATE_API_TOKEN, ADMIN_KEY,
# STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET) are injected at runtime (Fly/Cloud Run secrets) - never bake them into the image.
ENV ALERT_EMAIL=puzzleverseai@gmail.com
ENV PORT=8080
ENV DOCKER_BUILD=true
ENV REDIS_URL=redis://localhost:6379
# FORGE_WORKER_URL should be set via GCP Cloud Run environment variables
# ENV FORGE_WORKER_URL=https://claude-forge-worker.fly.dev
ENV SCREENSHOT_SERVICE_URL=http://178.156.231.255:3465
ENV PLAY_BASE_URL=https://quiz-web-frontend-917362189743.us-central1.run.app

# Create supervisor configuration for running Redis + Node.js
RUN echo '[supervisord]' > /etc/supervisor/conf.d/supervisord.conf && \
    echo 'nodaemon=true' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'user=root' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo '' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo '[program:redis]' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'command=redis-server --bind 0.0.0.0 --port 6379' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'autostart=true' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'autorestart=true' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stdout_logfile=/dev/stdout' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stdout_logfile_maxbytes=0' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stderr_logfile=/dev/stderr' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stderr_logfile_maxbytes=0' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo '' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo '[program:nodejs]' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'command=node server.js' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'directory=/backend' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'autostart=true' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'autorestart=true' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stdout_logfile=/dev/stdout' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stdout_logfile_maxbytes=0' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stderr_logfile=/dev/stderr' >> /etc/supervisor/conf.d/supervisord.conf && \
    echo 'stderr_logfile_maxbytes=0' >> /etc/supervisor/conf.d/supervisord.conf

# Run smoke tests before deployment
RUN echo "Running pre-deployment smoke tests..." \
    && node smoke-tests.js \
    && echo "Smoke tests passed - proceeding with deployment"

# Expose backend port
EXPOSE 8080

# Start both Redis and Node.js using supervisor
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
