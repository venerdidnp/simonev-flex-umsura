# SIMONEV FLEX UMSURA: satu image untuk Render (amd64) dan STB/ARM (arm64).

# --- Tahap 1: build frontend React (hasilnya frontend/dist) ---
FROM node:24-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- Tahap 2: aplikasi Django ---
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Library sistem untuk WeasyPrint (PDF) dan font serif pengganti
# Times New Roman (Liberation Serif, ukurannya setara).
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpango-1.0-0 \
        libpangoft2-1.0-0 \
        libharfbuzz0b \
        libharfbuzz-subset0 \
        fonts-liberation \
        fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY . .
COPY --from=frontend /app/frontend/dist ./frontend/dist

# Jalankan sebagai user biasa, bukan root.
RUN useradd --create-home --uid 1000 flex \
    && chmod +x docker-entrypoint.sh \
    && chown -R flex:flex /app
USER flex

# Render mengisi PORT; di STB/lokal default 8000.
ENV PORT=8000
EXPOSE 8000

ENTRYPOINT ["./docker-entrypoint.sh"]
