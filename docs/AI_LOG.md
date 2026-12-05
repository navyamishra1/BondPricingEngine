# AI Assistance Audit Log

## 1. AI Development Tools Used
- **Assistant:** Antigravity AI coding assistant (Gemini 4 Hydrogen) used for architecture scaffolding, Pydantic v2 model refactoring, test authoring, and documentation drafting.
- **Verification Authority:** All numerical claims were independently checked against `QuantLib 1.44`, `mpmath 1.4.1` (`mp.dps = 100`), `mypy --strict`, `ruff`, `import-linter`, `pytest-cov`, and live benchmark execution.

## 2. Genuine Defects Diagnosed & Corrected During Construction
1. **Constant-Price Rounding Residual in Log-Log OLS (`elasticity_engine/analyzer.py`):**
   - *Initial Defect:* When validating constant-price observations `[100, 100, 100]`, computing `Decimal("100").ln()` and subtracting `x_bar = sum(xs)/3` left a 1-ulp (`~1e-98`) rounding residual in `S_xx > 0`, allowing `fit_log_log_ols` to proceed instead of raising `ElasticityValidationError`.
   - *Diagnosis & Fix:* Added an explicit equality check `all(pt.price == observations[0].price ...)` plus a `S_xx <= Decimal("1e-42")` threshold guard in `fit_log_log_ols`.
2. **Pydantic v2 `ValueError` Wrapping Masking Domain Exceptions (`types.py`, `calendars.py`, `models.py`):**
   - *Initial Defect:* Raising `UnsupportedConventionError`, `TermSheetValidationError`, `CalendarValidationError`, or `ElasticityValidationError` inside `@model_validator` / `model_post_init` caused `pydantic_core` to wrap them inside `ValidationError`, breaking explicit `pytest.raises(UnsupportedConventionError)` contracts.
   - *Diagnosis & Fix:* Kept strict Pydantic v2 type/field checks inside `super().__init__(**data)` and moved domain invariant checks right after `super().__init__(**data)` in `__init__` so explicit domain exceptions propagate unwrapped.
3. **140-Step Decimal Continued-Fraction Bisection Performance (`elasticity_engine/t_dist.py`):**
   - *Initial Defect:* Calling uncached `_decimal_pi()` inside a 140-step linear bisection loop caused two unit tests calling `student_t_critical_95` to take 233 seconds combined.
   - *Diagnosis & Fix:* Cached `_decimal_pi()` and `_beta_half_integer(nu)` with `@lru_cache`, and replaced linear bisection with safeguarded Newton-Raphson using the exact Student-$t$ PDF derivative, cutting test runtime from ~233s to `< 0.7s` while maintaining `< 1e-28` parity against `mpmath`.
4. **Precision Loss in Default 28-Digit Context During Test Comparisons:**
   - *Initial Defect:* Subtracting 50-digit `Decimal` dirty and clean prices (`~104.95 - 103.15`) outside `localcontext(prec=50)` triggered 28-digit rounding mismatches at the 29th–48th digits.
   - *Diagnosis & Fix:* Executed test assertions inside `localcontext(prec=50)` accounting for 2-digit cancellation (`< 1e-46`).
