# Yubi Tier 1 High-Precision Bond Pricing & Elasticity Engine

A deterministic, 50-digit `Decimal`-only Tier 1 bond pricing engine (`bond_engine`) and a strictly decoupled statistical demand-elasticity package (`elasticity_engine`), validated with strict Pydantic v2 models, `mypy --strict`, `ruff`, `import-linter`, a 100-digit `mpmath` oracle, and `QuantLib 1.44`.

---

## One-Command Execution Routine

Runs architectural checks, invariant tests, sample pricing, yield solving, quick Decimal50 benchmark, and elasticity analysis (exits non-zero on any failure):

```bash
# POSIX / Linux / macOS / CI
uv run --frozen lint-imports && uv run --frozen pytest -q && uv run --frozen --no-sync bond-engine && uv run --frozen --no-sync python -m elasticity_engine
```

```powershell
# Windows PowerShell 5.1
uv run --frozen lint-imports; if ($LASTEXITCODE -eq 0) { uv run --frozen pytest -q }; if ($LASTEXITCODE -eq 0) { uv run --frozen --no-sync bond-engine }; if ($LASTEXITCODE -eq 0) { uv run --frozen --no-sync python -m elasticity_engine }
```

Or via Make / offline Docker runtime:

```bash
make run
# or multi-stage offline runtime (no dev packages, --network=none)
docker build -t yubi-bond-engine . && docker run --rm --network=none yubi-bond-engine
```

---

## Documentation Suite

- [SUBMISSION.md](SUBMISSION.md) — Technical engineering report (`<= 750` words)
- [docs/DOMAIN.md](docs/DOMAIN.md) — Tier 1 domain scope, Tier 2 exclusions, and monetary separation
- [docs/DERIVATIONS.md](docs/DERIVATIONS.md) — Mathematical derivations for all 8 day counts, pricing, YTM, and OLS elasticity
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Package boundaries, `import-linter` contracts, and data flow
- [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) — Hardware, pinned toolchain, and container specification
- [docs/AI_LOG.md](docs/AI_LOG.md) — AI development audit log and diagnosed defects

---

## Verified Scope (Tier 1 Only)

- **Supported Instruments:** Fixed-rate bullet bonds, zero-coupon bonds, and strictly regular coupon schedules (`ANNUAL`, `SEMI_ANNUAL`, `QUARTERLY`, `MONTHLY`).
- **Day-Count Conventions (8):** `30/360_US`, `30/360_BOND_BASIS`, `30E/360`, `30E/360_ISDA`, `ACT/360`, `ACT/365F`, `ACT/ACT_ISDA`, `ACT/ACT_ICMA`.
- **Calendars & BDCs:** Weekend-only (`WEEKEND`) and caller-supplied sorted/unique holiday calendars with explicit provenance; `UNADJUSTED`, `FOLLOWING`, `MODIFIED_FOLLOWING`, `PRECEDING`.
- **Monetary Separation:** Strict separation of `PricePer100` quotes and currency-denominated `CashAmount` values.
- **Independent Elasticity (`elasticity_engine`):** Midpoint arc elasticity (unclassified) and constant-elasticity log-log OLS $\ln(Q) = a + \varepsilon \ln(P)$ with 50-digit `Decimal` Student-$t$ 95% CI classification (`ELASTIC`, `INELASTIC`, `INCONCLUSIVE`).
- **Explicitly Unsupported (raises `UnsupportedConventionError`):** Floating-rate, callable/puttable, inflation-linked, step-up coupons, perpetual, defaulted, ex-coupon periods, amortization schedules, short/long stubs, and discount-curve pricing.

---

## Independent Oracle Verification

Installed versions: `QuantLib==1.44`, `mpmath==1.4.1`, `pydantic==2.14.4`, `import-linter==2.17`, `mypy==2.4.1`, `ruff==0.17.6`, `pytest==8.3.4`, `pytest-cov==7.1.0`, `hypothesis==6.122.3`, `rich==15.0.0`.
- **100-digit `mpmath` (`mp.dps=100`):** Verified fixed-bullet dirty/clean price, accrued, modified duration, convexity (`< 1e-40` delta), YTM solver (`< 1e-22`), and log-log OLS parameters + Student-$t_{0.975,df}$ critical values (`< 1e-28`).
- **QuantLib 1.44:** Verified fixed-bullet accrued interest across `ACT/360`, `ACT/365F`, `ACT/ACT_ISDA`, `ACT/ACT_ICMA`, `30/360_BOND_BASIS`, `30E/360` (`< 1e-11`); full price, YTM, duration, and convexity parity (`< 1e-10` price/YTM, `< 1e-8` duration, `< 1e-6` convexity) on `ACT/ACT_ICMA`, `30/360_BOND_BASIS`, `30E/360`, plus zero-coupon parity (`< 1e-11`).

---

## Reproducible Benchmark Results ([benchmarks/results.json](benchmarks/results.json))

Command: `uv run --frozen --no-sync python -m bond_engine.benchmark --full --out benchmarks/results.json`  
Environment: `Windows-11-10.0.26300-SP0`, `Intel64 Family 6 Model 154 Stepping 3`, `12` CPUs, `Python 3.12.10`, `Decimal(prec=50)`, `seed=42`.

| Benchmark Metric | Measured Decimal50 Result |
| :--- | :--- |
| Single-Bond Pricing (`30` reps) | `p50 = 1.7308 ms`, `p95 = 2.9876 ms`, `p99 = 3.0114 ms` |
| Single-Bond YTM Solve (`30` reps) | `p50 = 9.8883 ms`, `p95 = 19.1407 ms`, `p99 = 19.9283 ms` |
| Schedule Cold vs Cached (`30` reps) | Cold `p50 = 0.2864 ms` vs Cached `p50 = 0.0017 ms` |
| `10,000` Bonds (`3` reps, `1 / 2 / 4` workers) | `16,154.20 ms` (`619/s`) / `8,753.62 ms` (`1,142/s`) / `5,286.07 ms` (`1,891/s`) |
| `100,000` Bonds (`1` rep, `1 / 2 / 4` workers) | `159,169.65 ms` (`628/s`) / `79,547.20 ms` (`1,257/s`) / `46,334.85 ms` (`2,158/s`) |
| Worker Determinism (`1 == 2 == 4`) | `True` (exact equality across all tiers) |
| Peak Memory (`10,000`-bond workload) | `73.47 MiB` (`77,035,736 bytes`) |
