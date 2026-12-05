# UI Preflight & Environment Verification

Recorded directly from live command execution on branch `ui` prior to frontend implementation.

## 1. Host Environment
- **Operating System:** `Microsoft Windows NT 10.0.26300.0` (Windows 11)
- **Python (Global & `uv` Project Env):** `Python 3.12.10` (`uv 0.13.13`)
- **Node.js:** `v24.19.0` (pinned in `ui/web/.nvmrc` as `24.19.0` and `package.json` `engines`)
- **npm:** `11.17.0`
- **Git Branch:** `ui`
- **Protected Baseline SHA:** `3f6a19c462a725b94d9d6d76ebd95956bd47432d`

## 2. Backend Baseline Verification (Stage 1 Gate)
- **Test Suite (`uv run --frozen --no-sync pytest -v`):**
  - Total tests: `26`
  - Passed: `26`
  - Failed: `0`
  - Measured duration: `5.62 s` (`pytest` internal execution: `5.01 s`)
- **Documented `make run` Workflow (`lint-imports` + `pytest -q` + `bond-engine` + `python -m elasticity_engine`):**
  - Exit code: `0`
  - Measured duration: `15.98 s`
- **Core Packages Verified:** `src/bond_engine` (Tier 1 fixed-rate bullet & zero-coupon, Decimal50, 8 day counts, weekend/provenance calendars) and `src/elasticity_engine` (arc elasticity & log-log OLS).
