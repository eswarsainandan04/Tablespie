# Backend Dockerfile for Tablespie FastAPI + ONNX + VLM service (Railway & Docker)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH" \
    PORT=8000 \
    ONNX_MODEL_PATH=/app/storage/models/pp_doclayout_plus_L.onnx

WORKDIR /app

# Minimal OS libraries required by onnxruntime, pypdfium2, and TLS MySQL connections
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libgomp1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Create and activate isolated Python virtual environment
RUN python -m venv "${VIRTUAL_ENV}" \
    && pip install --no-cache-dir --upgrade pip setuptools wheel

# Install pinned Python dependencies inside the virtual environment
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Download PP-DocLayout-L ONNX model weights from GitHub Release asset (cached layer)
ARG ONNX_MODEL_URL=https://github.com/eswarsainandan04/Tablespie/releases/download/v1.0.0/pp_doclayout_plus_L.onnx
RUN mkdir -p /app/orchestrator/tokens /app/storage/models \
    && python -c "import os, urllib.request; url = os.environ['ONNX_MODEL_URL']; dest = '/app/storage/models/pp_doclayout_plus_L.onnx'; urllib.request.urlretrieve(url, dest); size = os.path.getsize(dest); assert size > 1000000, f'Downloaded ONNX file too small: {size}'"

# Copy backend source code and VLM prompt instructions
COPY . .

# Run as non-root user
RUN adduser --disabled-password --gecos "" appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; port = os.getenv('PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=5)"

# Respect Railway's dynamic $PORT while defaulting to 8000 locally
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
