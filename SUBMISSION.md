**Submission Header:** Problem 1 – High-Precision Bond Pricing Engine  
**Candidate Name:** [Full Name]  
**Institution & Roll Identifier:** [College Name | Roll Number]  
**GitHub Repository Link:** [Public GitHub Repository URL]  
**Target Commit Hash:** [Exact 7-to-40 character SHA]  

### 1. Problem Definition
Fixed-income infrastructure demands bit-deterministic valuation free of IEEE-754 `float64` rounding drift, strict day-count and calendar compliance, explicit domain boundaries, and statistically valid price-elasticity estimation. This Tier 1 implementation delivers exact 50-digit `Decimal` pricing for fixed-rate bullet and zero-coupon bonds with regular schedules, paired with an independent demand-elasticity package.

### 2. Solution Approach with Usecase
A fixed-income analyst or pricing pipeline:
1. Constructs a strict Pydantic v2 `BondSpec` rejecting binary floats and out-of-scope Tier 2 conventions (`UnsupportedConventionError`).
2. Supplies either the `WEEKEND` calendar or a provenance-tagged sorted unique `HolidayCalendar`.
3. Generates regular unadjusted accrual and adjusted payment cash flows (`generate_schedule`), preserving exact `CashAmount` vs `PricePer100` separation.
4. Computes dirty/clean prices, accrued interest, durations, convexity, DV01, or solves YTM in 50-digit `Decimal` (`ExactDecimalPricer`, `price_batch_decimal`).
5. Evaluates demand responsiveness independently via `elasticity_engine` (`compute_arc_elasticity`, `fit_log_log_ols`).

**Decision Trade-off:** Replaced NumPy `float64` batch arrays with pure 50-digit `Decimal` arithmetic and strict Pydantic v2 validation, trading raw hardware throughput for bit-exact determinism and zero floating-point leakage.

### 3. User Interface Design
The `bond-engine` CLI renders Rich summary tables (or `--raw-json`) reporting environment specs, 30-repetition single-operation percentiles (`p50/p95/p99`), cold/cached schedule timings, worker determinism, and batch throughput; `python -m elasticity_engine` prints JSON arc and log-log OLS elasticity diagnostics.

### 4. System Architecture & Technical Approach
- **Two Decoupled Packages:** `bond_engine` and `elasticity_engine` share zero imports, enforced by `import-linter` (3 contracts). Quarantined Tier 2 features raise `UnsupportedConventionError`.
- **Day-Count & Calendars:** Implemented all 8 conventions (`30/360_US`, `30/360_BOND_BASIS`, `30E/360`, `30E/360_ISDA`, `ACT/360`, `ACT/365F`, `ACT/ACT_ISDA`, `ACT/ACT_ICMA`) in `localcontext(prec=50)`. Calendars support `UNADJUSTED`, `FOLLOWING`, `MODIFIED_FOLLOWING`, and `PRECEDING` with no invented holiday tables.
- **Pricing & YTM Solver:** Uses exact `Decimal` period exponentiation and safeguarded Newton-Raphson with bisection fallback across `PERIODIC`, `CONTINUOUS`, and `SIMPLE` compounding.
- **Elasticity Engine:** Computes unclassified midpoint arc elasticity and constant-elasticity log-log OLS $\ln(Q) = a + \varepsilon \ln(P)$ with `Decimal.ln()`, Lentz continued-fraction Student-$t_{0.975,df}$ critical values, and 95% CI classification (`ELASTIC` if `hi < -1` or `lo > 1`, `INELASTIC` if `lo > -1` and `hi < 1`, else `INCONCLUSIVE`).

### 5. Invariants, Concurrency & Edge Conditions
- **Verified Invariants:** Par-coupon identity, clean/dirty/accrued identity, face-value scaling invariance, strict price-yield monotonicity, positive convexity, YTM round-trip accuracy, negative/near-boundary yields (`-1.95` semi-annual), and exact `workers=1, 2, 4` determinism.
- **Oracle & Static Verification:** Verified against `mpmath 1.4.1` (`mp.dps=100`, `< 1e-40` pricing/OLS parity, `< 1e-28` Student-$t$ CI), `QuantLib 1.44` (`< 1e-11` accrued parity across 6 conventions; `< 1e-10` clean/dirty/YTM parity on `ICMA`, `BondBasis`, `EurobondBasis`, and zero-coupon), `mypy --strict`, `ruff`, and an AST float-ban test.

### 6. Empirical Benchmarks & Performance Metrics
**Environment (`benchmarks/results.json`):** `Windows-11-10.0.26300-SP0`, `Intel64 Family 6 Model 154 Stepping 3` (`12` CPUs), `Python 3.12.10`, `Decimal(prec=50)`, `seed=42`, peak memory `73.47 MiB` (10k tier):
- Single-bond pricing (30 reps): `p50=1.7308 ms`, `p95=2.9876 ms`, `p99=3.0114 ms`
- Single-bond YTM solve (30 reps): `p50=9.8883 ms`, `p95=19.1407 ms`, `p99=19.9283 ms` (err `6.43e-30`)
- Schedule cold vs cached (30 reps): `p50=0.2864 ms` vs `0.0017 ms`
- `10,000` bonds (`1/2/4` workers, 3 reps): `16,154.20 / 8,753.62 / 5,286.07 ms` (`619 / 1,142 / 1,891 bonds/sec`)
- `100,000` bonds (`1/2/4` workers, 1 rep): `159,169.65 / 79,547.20 / 46,334.85 ms` (`628 / 1,257 / 2,158 bonds/sec`)

### 7. Trade-Off Analysis & Scalability Limits
Strict Pydantic validation per cash flow and Windows `ProcessPoolExecutor` spawn overhead dominate small batches (`500` bonds). At 100,000+ bonds, multi-worker batching scales 3.44x at 4 workers (`2,158 bonds/sec`); further speedup requires persistent worker pools while retaining `Decimal(prec=50)` calculations.

### 8. AI Assistance Audit Log (Mandatory)
- **Tools Utilized:** Antigravity coding assistant (Gemini 4 Hydrogen).
- **Flawed Logic Diagnosed & Fixed:** `fit_log_log_ols` initially failed to reject constant prices `[100, 100, 100]` because `Decimal("100").ln()` left a 1-ulp (`~1e-98`) residual in `S_xx > 0`, and Pydantic v2 wrapped `UnsupportedConventionError` inside `ValidationError`. Added explicit equality/`S_xx <= Decimal("1e-42")` guards in `analyzer.py` and post-`super().__init__` domain validation in models.
