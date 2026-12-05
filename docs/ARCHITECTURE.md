# System Architecture

## 1. Architectural Boundaries (`import-linter` Enforced)
The repository separates fixed-income valuation (`bond_engine`) and statistical demand analysis (`elasticity_engine`) into strictly isolated packages verified by three `import-linter` contracts in `pyproject.toml`:

1. **Isolation (`elasticity_engine` -> `bond_engine` forbidden):** `elasticity_engine` never imports `bond_engine` types, pricers, or schedules.
2. **Quarantine (`bond_engine` -> `elasticity_engine` & `bond_engine.experimental` forbidden):** Core `bond_engine` never pulls in experimental Tier 2 placeholders or elasticity code.
3. **Strict Internal Layering (`bond_engine`):**
   - `bond_engine.cli`
   - `bond_engine.benchmark`
   - `bond_engine.batch`
   - `bond_engine.pricer`
   - `bond_engine.schedule`
   - `bond_engine.day_count`
   - `bond_engine.calendars`
   - `bond_engine.types`

## 2. Execution & Data Flow
1. **Validation Boundary (`types.py`, `calendars.py`):** Strict Pydantic v2 models (`ConfigDict(frozen=True, extra="forbid", strict=True)`) reject binary `float` inputs, `datetime` objects where `date` is expected, unknown fields, invented calendars, and all 10 excluded Tier 2 features (`UnsupportedConventionError`).
2. **Schedule Generation (`schedule.py`):** Backward unadjusted date generation from `maturity_date` verifies exact alignment to `dated_date` (rejecting stubs), attaches exact 50-digit `Decimal` day-count fractions (`day_count.py`), and adjusts payment dates (`calendars.py`).
3. **Valuation & Yield Solving (`pricer.py`):** `ExactDecimalPricer` evaluates discounted cash flows and analytical derivatives in `localcontext(prec=50)`, returning `PricingResult` with explicit `PricePer100` and `CashAmount` separation.
4. **Deterministic Multi-Worker Batching (`batch.py`):** `price_batch_decimal` splits workloads into deterministic contiguous slices across `ProcessPoolExecutor(max_workers=workers)` (or inline when `workers == 1`) and reassembles results in input order, guaranteeing bit-exact equality across `1, 2, 4` workers.
5. **Independent Elasticity (`elasticity_engine/`):** `analyzer.py` and `t_dist.py` compute midpoint arc elasticity and 50-digit `Decimal` log-log OLS with Student-$t$ 95% confidence interval classification.
