# Domain Specification — Tier 1 Fixed-Income & Elasticity Scope

## 1. Tier 1 Bond Scope (Implemented & Verified)
The `bond_engine` package implements deterministic **50-digit `Decimal`** valuation exclusively for:
- **Fixed-Rate Bullet Bonds** (`Tier1BondType.FIXED_BULLET`) with constant coupon rate and 100% principal redemption at maturity.
- **Zero-Coupon Bonds** (`Tier1BondType.ZERO_COUPON`) with `Frequency.ZERO`, `coupon_rate == 0`, and 100% principal redemption at maturity.
- **Regular Coupon Schedules** (`ANNUAL`, `SEMI_ANNUAL`, `QUARTERLY`, `MONTHLY`) where stepping backward from `maturity_date` by `12 / frequency` months (preserving end-of-month when `end_of_month=True`) lands exactly on `dated_date`.

## 2. Explicit Tier 2 Exclusions (`UnsupportedConventionError`)
The following instruments and conventions are explicitly out of Tier 1 scope and raise `UnsupportedConventionError`:
1. Floating-rate bonds (`bond_type="FLOATING"`, `floating_spread`, `floating_index`, `floating_cap`, `floating_floor`).
2. Callable and putable bonds (`is_callable`, `is_puttable`, `call_schedule`, `put_schedule`).
3. Inflation-linked bonds (`is_inflation_linked`, `inflation_index`).
4. Step-up / step-down coupons (`coupon_steps`).
5. Perpetual bonds (`is_perpetual`).
6. Defaulted bonds (`is_defaulted`).
7. Ex-coupon / ex-dividend periods (`ex_coupon_days != 0`, `ex_dividend_days != 0`).
8. Amortization schedules (`amortization_schedule`).
9. Short and long stub schedules (`stub_rule`, `first_coupon_date`, `penultimate_coupon_date`, or non-aligned `[dated_date, maturity_date]`).
10. Discount-curve pricing (`discount_curve` on `BondSpec`, `ExactDecimalPricer.price_from_curve`, `bond_engine.experimental`).

## 3. Monetary Value Separation
- `PricePer100`: Clean price, dirty price, and accrued interest quoted per 100 units of face value (strictly invariant to `face_value` scaling).
- `CashAmount`: Currency-tagged monetary cash flows and valuation amounts (`amount` scaled by `face_value / 100`, 3-letter ISO currency code).

## 4. Calendars & Business-Day Conventions
- Built-in calendar: `WEEKEND` (Saturday/Sunday weekend-only; no invented national holidays).
- Custom calendars: Caller-supplied `HolidayCalendar` requiring non-empty `provenance` and strictly sorted, unique `holidays`.
- Supported conventions: `UNADJUSTED`, `FOLLOWING`, `MODIFIED_FOLLOWING`, `PRECEDING` (any other convention such as `MODIFIED_PRECEDING` raises `UnsupportedConventionError`).

## 5. Independent Elasticity Domain (`elasticity_engine`)
- **Arc Elasticity:** Midpoint formula over two strictly positive `(price, quantity)` observations (`ArcElasticityResult`); never classified.
- **Log-Log OLS:** Constant-elasticity regression $\ln(Q) = a + \varepsilon \ln(P)$ with $n \ge 3$ ($df = n - 2 \ge 1$), returning $\hat{\varepsilon}$, $\hat{a}$, standard error, $R^2$, $n$, $t_{0.975, n-2}$, 95% CI, and CI classification (`ELASTIC`, `INELASTIC`, `INCONCLUSIVE`).
