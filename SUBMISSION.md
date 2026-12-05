# Submission: Problem 1 – High-Precision Bond Pricing Engine

**Candidate Name:** Navya Mishra  
**Institution & Roll Identifier:** Vellore Institute of technology | 23BCE8044  
**GitHub Repository:** https://github.com/navyamishra1/BondPricingEngine  
**Target Commit Hash:** `9a273adb32f26e2d3611b4de185faeda62282eaf`  
**Target Branch:** `ui`

## 1. Problem Definition

Fixed-income valuation requires deterministic pricing, accurate cash-flow schedules, correct day-count and business-day conventions, and reliable yield and risk calculations. This implementation provides 50-digit Decimal-precision pricing for Tier 1 fixed-rate bullet and zero-coupon bonds with regular schedules. It also provides a separate demand-elasticity analysis package. Unsupported instrument features are explicitly rejected rather than approximated.

## 2. Solution Approach with Use Case

A pricing analyst submits a validated bond specification, settlement details, calendar input, and a market quote. The engine generates coupon and redemption cash flows, calculates accrued interest, and either prices the bond from yield or solves yield from clean or dirty price. It also computes risk measures and supports deterministic batch pricing.

A separate elasticity package calculates midpoint arc elasticity and log-log OLS regression with confidence-interval-based classification. Inputs outside the supported domain are rejected with explicit errors.

## 3. User Interface Design

BondIQ is a responsive React and TypeScript dashboard served through a FastAPI adapter. It contains four main sections:

- **Overview:** Engine status, supported instruments, metrics and recent calculations.
- **Bond Pricing:** Bond inputs, settlement conventions, clean/dirty price and yield calculations.
- **Risk & Cash Flows:** Duration, convexity, DV01, scenario repricing, cash-flow schedules and exports.
- **Analytics:** Elasticity analysis, CSV/JSON batch validation, portfolio pricing and exports.

A deterministic, rule-based assistant explains financial metrics and validation errors. The command-line interface remains available for reproducible execution and benchmarking. Financial calculations remain backend-owned using Decimal arithmetic; compact display values never replace the full-precision values used for calculations or copying.

## 4. System Architecture & Technical Approach

The implementation uses Python 3.12, Pydantic v2 validation, and Decimal arithmetic with a 50-digit context and explicit rounding. The `bond_engine` and `elasticity_engine` packages are decoupled and checked using import-linter contracts.

Eight day-count conventions are implemented: 30/360 US, 30/360 Bond Basis, 30E/360, 30E/360 ISDA, ACT/360, ACT/365F, ACT/ACT ISDA, and ACT/ACT ICMA. Supported business-day adjustments are Unadjusted, Following, Modified Following, and Preceding, using weekends or caller-supplied holidays with provenance. No implicit national holiday tables are assumed.

The engine distinguishes `CashAmount` from `PricePer100` and supports clean/dirty pricing, YTM solving, duration, convexity and DV01. FastAPI provides the UI adapter, while Docker and pinned dependencies support reproducible execution.

## 5. Invariants, Concurrency & Edge Conditions

Tests cover clean/dirty/accrued identity, par-coupon identity, face-value scaling, price-yield monotonicity, positive convexity, YTM round-trip accuracy, negative and near-boundary yields, and deterministic results with 1, 2 and 4 workers.

Binary floating-point inputs are rejected at financial boundaries. Unsupported features—including floaters, callable/putable, inflation-linked, convertible, step-up, perpetual, defaulted and ex-coupon bonds—are explicitly rejected. Calendar inputs must be supplied explicitly.

Oracle checks use mpmath 1.4.1 at 100 decimal digits and QuantLib 1.44 with documented tolerances. Static verification includes strict mypy, Ruff, import-linter and an AST-based floating-point ban test.

## 6. Empirical Benchmarks & Performance Metrics

Benchmarks were run on Windows 11, Python 3.12.10, a 12-CPU Intel system, Decimal precision 50 and seed 42.

Across 30 repetitions, single-bond pricing recorded p50/p95/p99 of 1.7308/2.9876/3.0114 ms. YTM solving recorded 9.8883/19.1407/19.9283 ms, with sample YTM round-trip error of 6.43e-30. Schedule generation measured 0.2864 ms cold and 0.0017 ms cached.

For 10,000 bonds (three repetitions), 1/2/4 workers took 16,154.20/8,753.62/5,286.07 ms, achieving 619/1,142/1,891 bonds per second.

For 100,000 bonds, the corresponding measurements were 159,169.65/79,547.20/46,334.85 ms, achieving 628/1,257/2,158 bonds per second. These are preliminary single-run measurements, not statistically robust estimates.

## 7. Trade-Off Analysis & Scalability Limits

Decimal precision and strict validation reduce floating-point drift and improve reproducibility, but require more CPU time than binary floating-point arithmetic. Process-pool startup and serialization overhead can dominate small batches, particularly around 500 bonds.

The repeated 10,000-bond benchmarks show improved throughput with additional workers. The 100,000-bond single-run results are indicative only. Larger workloads may benefit from persistent worker pools, profiling and optimized serialization while retaining Decimal guarantees.

## 8. AI Assistance Audit Log (Mandatory)

Antigravity's coding assistant (Gemini 4 Hydrogen) was used during development.

One AI-assisted elasticity implementation did not reliably reject constant-price observations such as `[100, 100, 100]`. Decimal logarithm rounding left a tiny non-zero variance that passed the initial `S_xx > 0` check. An adversarial test exposed the issue.

The implementation was corrected using an explicit near-zero variance guard (`S_xx <= Decimal("1e-42")`) and domain validation after Pydantic initialization. Regression tests were added and executed with the full test suite.

AI-generated changes were treated as proposals and independently verified through invariants, oracle comparisons, static checks and automated tests.
