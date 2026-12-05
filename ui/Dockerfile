# syntax=docker/dockerfile:1

# Stage 1: Build static frontend bundle (Node 24.19.0 exact pin matching .nvmrc)
FROM node:24.19.0-slim AS web_builder

WORKDIR /app
COPY data/sample/ui_demo ./data/sample/ui_demo
COPY ui/web/package.json ui/web/package-lock.json ui/web/.npmrc ./ui/web/

WORKDIR /app/ui/web
RUN npm ci

COPY ui/web/tsconfig.json ui/web/vite.config.ts ui/web/tailwind.config.ts ui/web/postcss.config.js ui/web/index.html ./
COPY ui/web/scripts ./scripts
COPY ui/web/src ./src
RUN npm run lint:finance && npm run build

# Stage 2: Pinned uv binary (matching root Dockerfile)
FROM ghcr.io/astral-sh/uv:0.13.13@sha256:b22461f453ec935bce4a4c3f81f6a0b108868936a28d19ba268187a561bb27af AS uv_bin

# Stage 3: Python 3.12.10 backend + FastAPI UI adapter deps (--no-dev --extra ui)
FROM python:3.12.10-slim-bookworm@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db AS py_builder

COPY --from=uv_bin /uv /uvx /bin/

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --extra ui --no-install-project

COPY src ./src
RUN uv sync --frozen --no-dev --extra ui --no-editable

# Stage 4: Single-port production UI container (FastAPI + static Vite bundle on :8000)
FROM python:3.12.10-slim-bookworm@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db AS runtime

RUN useradd --create-home --shell /usr/sbin/nologin appuser
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH="/app" \
    PATH="/app/.venv/bin:$PATH"

COPY --from=py_builder --chown=appuser:appuser /app/.venv /app/.venv
COPY --chown=appuser:appuser src ./src
COPY --chown=appuser:appuser ui/__init__.py ./ui/__init__.py
COPY --chown=appuser:appuser ui/api ./ui/api
COPY --from=web_builder --chown=appuser:appuser /app/ui/web/dist ./ui/web/dist

USER appuser
EXPOSE 8000

CMD ["uvicorn", "ui.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
