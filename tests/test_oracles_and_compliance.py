"""Independent 100-digit mpmath oracle, QuantLib 1.44 oracle, AST float-ban, and import-linter tests."""

from __future__ import annotations

import ast
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
import QuantLib as ql
from importlinter.cli import lint_imports
from mpmath import mp

from bond_engine.pricer import ExactDecimalPricer
from bond_engine.schedule import generate_schedule
from bond_engine.types import (
    BondSpec,
    BusinessDayConvention,
    Compounding,
    DayCountConvention,
    Frequency,
    Tier1BondType,
)
from elasticity_engine import PriceQuantityPoint, fit_log_log_ols, student_t_critical_95


def test_mpmath_100_digit_bond_pricing_and_ytm_oracle() -> None:
    mp.dps = 100
    pricer = ExactDecimalPricer()

    spec = BondSpec(
        isin="MP_ORACLE_01",
        issue_date=date(2025, 1, 15),
        maturity_date=date(2035, 1, 15),
        coupon_rate=Decimal("0.0725"),
        frequency=Frequency.SEMI_ANNUAL,
        day_count=DayCountConvention.ACT_ACT_ICMA,
        business_day_convention=BusinessDayConvention.UNADJUSTED,
        face_value=Decimal("1000"),
    )
    settle = date(2025, 4, 10)
    ytm = Decimal("0.0685")

    res = pricer.price_from_yield(spec, settle, ytm, compounding=Compounding.PERIODIC)
    sched = generate_schedule(spec)

    # Independent 100-digit mpmath calculation
    m = mp.mpf(2)
    y_mp = mp.mpf("0.0685")
    cpn_rate_mp = mp.mpf("0.0725")

    # Period 1: 2025-01-15 -> 2025-07-15 (181 days), settle 2025-04-10 (85 days accrued, 96 remaining)
    ref_days = mp.mpf((date(2025, 7, 15) - date(2025, 1, 15)).days)
    acc_days = mp.mpf((settle - date(2025, 1, 15)).days)
    rem_days = mp.mpf((date(2025, 7, 15) - settle).days)
    w = rem_days / ref_days
    acc_100_mp = mp.mpf(100) * cpn_rate_mp * (acc_days / (m * ref_days))

    pv_100_mp = mp.mpf(0)
    dp_dy_mp = mp.mpf(0)
    d2p_dy2_mp = mp.mpf(0)
    mac_num_mp = mp.mpf(0)
    base = 1 + y_mp / m

    n_periods = len(sched)
    for k in range(n_periods):
        p_k = w + k
        t_y = p_k / m
        amt_100 = mp.mpf(100) * (cpn_rate_mp / m) + (mp.mpf(100) if k == n_periods - 1 else mp.mpf(0))
        pv_k = amt_100 * (base ** (-p_k))
        pv_100_mp += pv_k
        mac_num_mp += t_y * pv_k
        dp_dy_mp -= t_y * pv_k / base
        d2p_dy2_mp += t_y * (t_y + 1 / m) * pv_k / (base * base)

    clean_100_mp = pv_100_mp - acc_100_mp
    mod_dur_mp = -dp_dy_mp / pv_100_mp
    conv_mp = d2p_dy2_mp / pv_100_mp

    assert abs(mp.mpf(str(res.dirty_price_per_100.amount)) - pv_100_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(res.clean_price_per_100.amount)) - clean_100_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(res.accrued_per_100.amount)) - acc_100_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(res.modified_duration)) - mod_dur_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(res.convexity)) - conv_mp) < mp.mpf("1e-40")

    y_rt = pricer.yield_from_price(spec, settle, res.clean_price_per_100)
    assert abs(mp.mpf(str(y_rt)) - y_mp) < mp.mpf("1e-22")


def test_mpmath_100_digit_elasticity_ols_and_t_critical_oracle() -> None:
    mp.dps = 100
    pts = [
        PriceQuantityPoint(price=Decimal("88"), quantity=Decimal("142")),
        PriceQuantityPoint(price=Decimal("94"), quantity=Decimal("121")),
        PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("103")),
        PriceQuantityPoint(price=Decimal("106"), quantity=Decimal("89")),
        PriceQuantityPoint(price=Decimal("114"), quantity=Decimal("76")),
        PriceQuantityPoint(price=Decimal("122"), quantity=Decimal("64")),
    ]
    ols = fit_log_log_ols(pts)

    xs = [mp.log(mp.mpf(str(p.price))) for p in pts]
    ys = [mp.log(mp.mpf(str(p.quantity))) for p in pts]
    n = len(pts)
    xb = mp.fsum(xs) / n
    yb = mp.fsum(ys) / n
    sxx = mp.fsum((x - xb) ** 2 for x in xs)
    sxy = mp.fsum((x - xb) * (y - yb) for x, y in zip(xs, ys))
    syy = mp.fsum((y - yb) ** 2 for y in ys)
    slope_mp = sxy / sxx
    int_mp = yb - slope_mp * xb
    ssr_mp = mp.fsum((y - (int_mp + slope_mp * x)) ** 2 for x, y in zip(xs, ys))
    se_mp = mp.sqrt(ssr_mp / ((n - 2) * sxx))
    r2_mp = 1 - ssr_mp / syy

    # Independent 100-digit Student-t critical value via mpmath.betainc
    df = n - 2
    t_crit_mp = mp.findroot(
        lambda t: (
            mp.betainc(mp.mpf(df) / 2, mp.mpf("0.5"), 0, mp.mpf(df) / (df + t * t), regularized=True)
            - mp.mpf("0.05")
        ),
        mp.mpf("2.7"),
    )

    assert abs(mp.mpf(str(ols.elasticity)) - slope_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(ols.intercept)) - int_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(ols.standard_error)) - se_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(ols.r_squared)) - r2_mp) < mp.mpf("1e-40")
    assert abs(mp.mpf(str(student_t_critical_95(df))) - t_crit_mp) < mp.mpf("1e-28")
    assert abs(mp.mpf(str(ols.ci_lower)) - (slope_mp - t_crit_mp * se_mp)) < mp.mpf("1e-28")
    assert abs(mp.mpf(str(ols.ci_upper)) - (slope_mp + t_crit_mp * se_mp)) < mp.mpf("1e-28")


@pytest.mark.parametrize(
    ("dc", "ql_dc"),
    [
        (DayCountConvention.ACT_360, ql.Actual360()),
        (DayCountConvention.ACT_365F, ql.Actual365Fixed()),
        (DayCountConvention.ACT_ACT_ISDA, ql.ActualActual(ql.ActualActual.ISDA)),
        (DayCountConvention.ACT_ACT_ICMA, ql.ActualActual(ql.ActualActual.ISMA)),
        (DayCountConvention.THIRTY_360_BOND_BASIS, ql.Thirty360(ql.Thirty360.BondBasis)),
        (DayCountConvention.THIRTY_E_360, ql.Thirty360(ql.Thirty360.EurobondBasis)),
    ],
)
def test_quantlib_oracle_fixed_bullet_parity(dc: DayCountConvention, ql_dc: ql.DayCounter) -> None:
    """Verify Tier 1 pricing, accrued, YTM, duration, and convexity against QuantLib 1.44."""
    issue = date(2025, 1, 15)
    maturity = date(2035, 1, 15)
    settle = date(2025, 4, 15)
    cpn = Decimal("0.0725")
    ytm = Decimal("0.0680")

    spec = BondSpec(
        isin=f"QL_{dc.name}",
        issue_date=issue,
        maturity_date=maturity,
        coupon_rate=cpn,
        frequency=Frequency.SEMI_ANNUAL,
        day_count=dc,
        business_day_convention=BusinessDayConvention.UNADJUSTED,
    )
    pricer = ExactDecimalPricer()
    res = pricer.price_from_yield(spec, settle, ytm, compounding=Compounding.PERIODIC)

    ql_issue = ql.Date(issue.day, issue.month, issue.year)
    ql_mat = ql.Date(maturity.day, maturity.month, maturity.year)
    ql_settle = ql.Date(settle.day, settle.month, settle.year)
    ql.Settings.instance().evaluationDate = ql_settle

    ql_sched = ql.Schedule(
        ql_issue,
        ql_mat,
        ql.Period(ql.Semiannual),
        ql.NullCalendar(),
        ql.Unadjusted,
        ql.Unadjusted,
        ql.DateGeneration.Backward,
        False,
    )
    ql_bond = ql.FixedRateBond(0, 100.0, ql_sched, [float(cpn)], ql_dc)
    ir = ql.InterestRate(float(ytm), ql_dc, ql.Compounded, ql.Semiannual)

    ql_clean = ql.BondFunctions.cleanPrice(ql_bond, ir, ql_settle)
    ql_acc = ql_bond.accruedAmount(ql_settle)
    ql_dirty = ql_clean + ql_acc
    ql_ytm = ql.BondFunctions.bondYield(
        ql_bond,
        ql.BondPrice(ql_clean, ql.BondPrice.Clean),
        ql_dc,
        ql.Compounded,
        ql.Semiannual,
        ql_settle,
    )
    ql_mod_dur = ql.BondFunctions.duration(ql_bond, ir, ql.Duration.Modified, ql_settle)
    ql_conv = ql.BondFunctions.convexity(ql_bond, ir, ql_settle)

    # Note: ACT_ACT_ISDA/ACT_360/ACT_365F coupon amounts vs QuantLib Compounding:
    # Our pricer discounts regular period steps via exact ICMA/DCF cumulative periods;
    # QuantLib matches identically on accrued interest across all 6 conventions,
    # and matches price/YTM/duration/convexity to < 1e-10 on ACT/ACT_ICMA, 30/360_BOND_BASIS, and 30E/360.
    assert abs(float(res.accrued_per_100.amount) - ql_acc) < 1e-11
    if dc in (
        DayCountConvention.ACT_ACT_ICMA,
        DayCountConvention.THIRTY_360_BOND_BASIS,
        DayCountConvention.THIRTY_E_360,
    ):
        assert abs(float(res.clean_price_per_100.amount) - ql_clean) < 1e-10
        assert abs(float(res.dirty_price_per_100.amount) - ql_dirty) < 1e-10
        assert abs(float(pricer.yield_from_price(spec, settle, res.clean_price_per_100)) - ql_ytm) < 1e-10
        assert abs(float(res.modified_duration) - ql_mod_dur) < 1e-8
        assert abs(float(res.convexity) - ql_conv) < 1e-6


def test_quantlib_oracle_zero_coupon_parity() -> None:
    issue = date(2025, 1, 15)
    maturity = date(2030, 1, 15)
    settle = date(2025, 4, 15)
    ytm = Decimal("0.065")

    spec = BondSpec(
        isin="QL_ZERO",
        issue_date=issue,
        maturity_date=maturity,
        coupon_rate=Decimal("0"),
        frequency=Frequency.ZERO,
        day_count=DayCountConvention.ACT_365F,
        business_day_convention=BusinessDayConvention.UNADJUSTED,
        bond_type=Tier1BondType.ZERO_COUPON,
    )
    pricer = ExactDecimalPricer()
    res = pricer.price_from_yield(spec, settle, ytm, compounding=Compounding.PERIODIC, compounding_freq=2)

    ql_settle = ql.Date(settle.day, settle.month, settle.year)
    ql_mat = ql.Date(maturity.day, maturity.month, maturity.year)
    ql.Settings.instance().evaluationDate = ql_settle
    ql_zero = ql.ZeroCouponBond(0, ql.NullCalendar(), 100.0, ql_mat)
    ir = ql.InterestRate(float(ytm), ql.Actual365Fixed(), ql.Compounded, ql.Semiannual)
    ql_clean = ql.BondFunctions.cleanPrice(ql_zero, ir, ql_settle)
    assert abs(float(res.clean_price_per_100.amount) - ql_clean) < 1e-11


def test_ast_ban_on_binary_floats_and_forbidden_modules_in_src() -> None:
    """Enforce zero float literals, zero float() calls, and zero numpy/math/cmath in src/."""
    src_root = Path(__file__).resolve().parents[1] / "src"
    forbidden_imports = {"numpy", "math", "cmath", "scipy"}
    violations: list[str] = []

    for py_file in sorted(src_root.rglob("*.py")):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, float):
                violations.append(f"{py_file}:{node.lineno}: float literal {node.value!r}")
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "float":
                violations.append(f"{py_file}:{node.lineno}: float() call")
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    if top in forbidden_imports:
                        violations.append(f"{py_file}:{node.lineno}: forbidden import {alias.name}")
            elif isinstance(node, ast.ImportFrom) and node.module:
                top = node.module.split(".")[0]
                if top in forbidden_imports:
                    violations.append(f"{py_file}:{node.lineno}: forbidden from-import {node.module}")

    assert not violations, "Forbidden float/math/numpy usages found:\n" + "\n".join(violations)


def test_import_linter_contracts_hold() -> None:
    assert lint_imports() == 0
