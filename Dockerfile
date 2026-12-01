# ---- Stage 1: build the React frontend ----
FROM node:20-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- Stage 2: runtime — Node.js API + Python imaging sidecar ----
FROM node:20-bookworm-slim
ENV NODE_ENV=production \
    NAVIGATION_HOST=0.0.0.0 \
    NAVIGATION_DATA_DIR=/data \
    PYTHONDONTWRITEBYTECODE=1
WORKDIR /app

# Python runtime for the imaging/vision/PDF sidecar
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/*

COPY server/requirements-imaging.txt /tmp/requirements-imaging.txt
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/requirements-imaging.txt

# Production Node dependencies (better-sqlite3 ships prebuilt binaries)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY --from=web /app/dist ./dist

RUN mkdir -p /data

EXPOSE 10000
CMD ["node", "server/node/index.js"]
