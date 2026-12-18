# syntax=docker/dockerfile:1.7
FROM python:3.12-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:0.7.12 /uv /uvx /bin/

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY app ./app
RUN uv sync --frozen --no-dev

FROM python:3.12-slim AS runtime

WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    CHRONOMESH_ENV=production \
    CHRONOMESH_HOST=0.0.0.0 \
    CHRONOMESH_PORT=8000 \
    CHRONOMESH_DATABASE_URL=sqlite+aiosqlite:///./data/chronomesh.db

RUN addgroup --system --gid 1001 chronomesh \
    && adduser --system --uid 1001 --ingroup chronomesh chronomesh \
    && mkdir -p /app/data \
    && chown -R chronomesh:chronomesh /app

COPY --from=builder --chown=chronomesh:chronomesh /app/.venv /app/.venv
COPY --from=builder --chown=chronomesh:chronomesh /app/app /app/app

USER chronomesh
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; p=os.environ.get('PORT', os.environ.get('CHRONOMESH_PORT', '8000')); urllib.request.urlopen(f'http://127.0.0.1:{p}/healthz', timeout=3)"

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
