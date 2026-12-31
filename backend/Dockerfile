# syntax=docker/dockerfile:1
# dilovod API: FastAPI.
# Build from the repository root: docker build -f backend/Dockerfile -t dilovod-api backend

ARG PYTHON=python:3.13-slim-bookworm

# --- build: dependencies and the app into /app/.venv --------------------------------
FROM ${PYTHON} AS build
COPY --from=ghcr.io/astral-sh/uv:0.11.32 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

# --- runtime ---------------------------------------------------------------------------
FROM ${PYTHON}
RUN useradd --create-home --uid 10001 dilovod \
 && mkdir -p /data/logs && chown dilovod /data/logs
WORKDIR /app
COPY --from=build /app/.venv /app/.venv
COPY alembic.ini ./
COPY migrations ./migrations

ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    HOME=/home/dilovod \
    LOG_DIR=/data/logs
USER dilovod
EXPOSE 8000
# while it starts it is asked every second: «docker compose up --wait» otherwise waits 30 s for the first answer
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')"]
# Migrations first (a no-op when up to date), then the API. Behind Caddy only:
# the client IP for the audit log comes from X-Forwarded-For.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn --factory dilovod.api.app:create_app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*' --timeout-graceful-shutdown 5"]
