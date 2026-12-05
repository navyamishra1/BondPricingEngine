# Environment & Reproducibility Specification

## 1. Host & Runtime Environment (Observed)
- **Operating System:** Windows 11 (`Windows-11-10.0.26300-SP0`)
- **CPU:** `Intel64 Family 6 Model 154 Stepping 3, GenuineIntel` (`12` logical CPUs)
- **Python Version:** `3.12.10` (`requires-python = ">=3.12,<3.13"`)
- **Package Manager & Lockfile:** `uv 0.13.13` with hash-verified `uv.lock` (checked via `uv lock --check`).

## 2. Exact Pinned Dependencies (`pyproject.toml`)
### Runtime Dependencies
- `pydantic==2.14.4`
- `rich==15.0.0`

### Development & Verification Dependencies
- `pytest==8.3.4`
- `pytest-cov==7.1.0`
- `hypothesis==6.122.3`
- `mpmath==1.4.1`
- `QuantLib==1.44`
- `import-linter==2.17`
- `mypy==2.4.1`
- `ruff==0.17.6`

## 3. Container Definition (`Dockerfile`)
- **Builder Base:** `python:3.12.10-slim-bookworm@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db`
- **uv Binary Source:** `ghcr.io/astral-sh/uv:0.13.13@sha256:b22461f453ec935bce4a4c3f81f6a0b108868936a28d19ba268187a561bb27af`
- **Builder Install:** `uv sync --frozen --no-dev --no-install-project` followed by `uv sync --frozen --no-dev --no-editable` (excludes all dev/test/oracle packages from the runtime `.venv`).
- **Runtime Stage:** Minimal `python:3.12.10-slim-bookworm` digest-pinned image copying only `/app/.venv`, running as non-root `appuser` with offline `ENTRYPOINT ["bond-engine"]` (`--network=none` compatible).
- **Test Stage (`--target test`):** Verified inside `linux/amd64` Docker Desktop (`26 passed in 3.21s`).
- **Runtime Verification (`--target runtime`):** Verified `--network=none` offline execution (`bond-engine`, `python -m elasticity_engine`, explicit sample pricing/YTM round-trip, Python `3.12.10`, 10 runtime-only distributions with zero dev packages) in `16.66s` (`7.76s` incremental build).
