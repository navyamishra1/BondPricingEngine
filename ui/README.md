# BondIQ — Intelligent Fixed Income Analytics

> *"Precision in every price."*

BondIQ is the institutional web presentation layer for `D:\bond_pricing_engine` (**Yubi Engineering Campus Challenge, Problem 1 — High-Precision Bond Pricing Engine**). It pairs a **FastAPI** thin Decimal50 API adapter (`ui/api/`) with a **React 18 + TypeScript + Vite + Tailwind CSS** dashboard (`ui/web/`).

---

## Quick Start (Local Development)

### 1. Prerequisites
- **Python 3.12.10** + [`uv`](https://docs.astral.sh/uv/)
- **Node.js `24.19.0`** (`ui/web/.nvmrc`) + **npm `11.17.0`**

### 2. Install UI dependencies (isolated from core backend)
```powershell
uv sync --frozen --extra ui
cd ui/web
npm ci
```

### 3. Run the backend API & frontend dev server (2 terminals)
**Terminal 1 — FastAPI API Adapter (`http://127.0.0.1:8000`):**
```powershell
uv run --frozen --no-sync uvicorn ui.api.app:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Vite Dev Server (`http://127.0.0.1:5173`):**
```powershell
cd ui/web
npm run dev
```

Open **`http://127.0.0.1:5173`** in your browser. All `/api/v1/*` requests proxy automatically to `http://127.0.0.1:8000`.

### Single-Port Production Serve (No Vite Dev Server Needed)
Build the static bundle once, then let FastAPI serve both API and SPA from a single URL (**`http://127.0.0.1:8000`**):
```powershell
cd ui/web ; npm run build ; cd ../..
uv run --frozen --no-sync uvicorn ui.api.app:app --host 127.0.0.1 --port 8000
```

### Containerized Single-Port UI (`ui/Dockerfile`)
```powershell
docker build -t bondiq-ui -f ui/Dockerfile .
docker run --rm -p 8000:8000 bondiq-ui
```
Note: Root `Dockerfile` and `make run` remain completely isolated from UI dependencies (`[project.optional-dependencies] ui` is never installed in the root production image).

---

## Dashboard Sections (4 Core Modules)

1. **Overview (`/`, `Alt+1`)**
   - Live engine status pill from `GET /api/v1/meta`, supported Tier 1 instruments count, latest clean price & yield, Decimal session-average latency (`POST /api/v1/session/average`), completed portfolio runs, quick navigation actions, and session calculation history (`sessionStorage`).
2. **Bond Pricing (`/workbench`, `Alt+2`)**
   - Keyboard-accessible Tier 1 fixed-rate bullet and zero-coupon pricing (`YIELD -> PRICE` and `CLEAN/DIRTY PRICE -> YIELD`).
   - API-driven dropdowns populated strictly from `GET /api/v1/meta`, T+n / custom holiday settlement, Cash Mode with explicit rounding policies, byte-for-byte Decimal string rendering, and exact JSON/CSV export.
3. **Risk & Cash Flows (`/risk`, `Alt+3`)**
   - **Yield & Risk Scenarios tab**: Macaulay duration, Modified duration, Convexity, DV01, interactive scenario index explorer, and backend-repriced price-vs-yield curve (`POST /api/v1/scenario/price-yield`).
   - **Cash-Flow Schedule tab**: Recharts schedule bar visualization, sortable cash-flow event table (`POST /api/v1/cashflows`), event detail drawer, and JSON/CSV export.
4. **Analytics (`/analytics`, `Alt+4`)**
   - **Elasticity Lab tab**: CSV upload & column mapping (`POST /api/v1/elasticity`), midpoint arc estimates, 50-digit Decimal log-log OLS estimation with Student-t 95% CI and strict `ELASTIC` / `INELASTIC` / `INCONCLUSIVE` rules, plus 2-observation arc-only fallback.
   - **Batch Portfolio tab**: Pre-submit row validation (`POST /api/v1/batch/validate`), multi-worker Decimal50 batch pricing (`POST /api/v1/batch`), server-side filter/sort/pagination (`GET /api/v1/batch/{job_id}/results`), and full CSV/JSON export including error rows.

An embedded **BondIQ Assistant** drawer offers instant deterministic template explanations of active bond metrics and backend error codes (*"Rule-based explainer · An LLM-based assistant is not connected."*).

---

## Why React + Vite + FastAPI (vs. Streamlit)

- **Zero JS financial arithmetic**: Binary floating-point operations (`Number()`, `parseFloat`, `Math.*`, unary `+`, `.toFixed()`) are blocked outside the single coordinate helper `src/lib/renderGeometry.ts` via `npm run lint:finance`.
- **Canonical Decimal JSON**: `ui/api/serializer.py` serializes Python `Decimal` values strictly as fixed-point JSON strings (`CanonicalJSONResponse`, `sort_keys=True`) and rejects unquoted JSON floats with HTTP `422` (`FLOAT_INPUT_FORBIDDEN`).
- **Session state & responsiveness**: Full keyboard shortcuts (`Alt+1..4`, `[`), responsive dark glassmorphism from `320 px` to `1440+ px`, request cancellation (`AbortController`), and WCAG AA compliance verified automatically via `@axe-core/playwright`.

---

## Screenshots (Captured from Live Running App via Playwright)

| Section | Preview |
|---|---|
| **Overview** | ![BondIQ Overview](docs/screenshots/overview.png) |
| **Bond Pricing** | ![BondIQ Bond Pricing](docs/screenshots/workbench.png) |
| **Risk & Cash Flows (Risk)** | ![BondIQ Risk Analytics](docs/screenshots/risk.png) |
| **Risk & Cash Flows (Schedule)** | ![BondIQ Cash Flows](docs/screenshots/cashflows.png) |
| **Analytics (Elasticity Lab)** | ![BondIQ Elasticity Lab](docs/screenshots/elasticity.png) |
| **Analytics (Batch Portfolio)** | ![BondIQ Portfolio Batch](docs/screenshots/portfolio.png) |

---

## Verification & Testing Commands

```powershell
# FastAPI adapter & 24-case ExactDecimalPricer byte-for-byte parity tests
uv run --frozen --no-sync pytest -v ui/api/tests

# Frontend static financial guard, TypeScript check, Vitest unit tests, and Vite build
cd ui/web
npm run lint:finance
npm run test
npm run build

# End-to-end Chromium + @axe-core/playwright WCAG AA + 10,000-row batch stress test
npm run test:e2e
```

---

## Known Tier 1 Scope & Backend Boundaries

Features not implemented in the protected Tier 1 Python engine (`bond_engine` / `elasticity_engine`) are excluded from the API/UI rather than approximated:
- Tier 2 instruments (floating-rate, callable/putable, inflation-linked, step-up, perpetual, defaulted, ex-coupon, amortized, short/long stubs, discount curves).
- Per-cashflow present value breakdown (`per_cashflow_pv_supported: false`), risk contribution decomposition (`risk_contribution_supported: false`), OLS fitted curve overlay (`fitted_line_supported: false`), live intra-batch progress polling, and batch cancellation.
