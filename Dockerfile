# Stage 1: Pinned uv binary
FROM ghcr.io/astral-sh/uv:0.13.13@sha256:b22461f453ec935bce4a4c3f81f6a0b108868936a28d19ba268187a561bb27af AS uv_bin

# Stage 2: Production dependency resolution & non-editable wheel build (no dev dependencies)
FROM python:3.12.10-slim-bookworm@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db AS builder

COPY --from=uv_bin /uv /uvx /bin/

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

# Stage 3: Verification & test stage (includes dev/oracle/static-analysis dependencies & tests)
FROM builder AS test

COPY tests ./tests
RUN uv sync --frozen --no-editable

CMD ["uv", "run", "--frozen", "--no-sync", "pytest", "-v"]

# Stage 4: Minimal offline runtime image (no dev dependencies, no uv, non-root user)
FROM python:3.12.10-slim-bookworm@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db AS runtime

RUN useradd --create-home --shell /usr/sbin/nologin appuser
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

COPY --from=builder --chown=appuser:appuser /app/.venv /app/.venv

USER appuser

ENTRYPOINT ["bond-engine"]
CMD ["--n-bonds", "500", "--repetitions", "3"]
