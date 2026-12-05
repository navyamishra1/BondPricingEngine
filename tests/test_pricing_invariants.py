"""Comprehensive Tier 1 pricing invariants, CashAmount/PricePer100 separation, and worker determinism."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from bond_engine.batch import price_batch_decimal
from bond_engine.pricer import ExactDecimalPricer
from bond_engine.schedule import generate_schedule
from bond_engine.types import (
    PRECISION_DIGITS,
    BondSpec,
    BusinessDayConvention,
    CashAmount,
    Compounding,
    DayCountConvention,
    Frequency,
    PricePer100,
    PricingConvergenceError,
    TermSheetValidationError,
    Tier1BondType,
)


def _bullet(
    face: Decimal = Decimal("100"),
    cpn: Decimal = Decimal("0.075"),
    freq: Frequency = Frequency.SEMI_ANNUAL,
    dc: DayCountConvention = DayCountConvention.ACT_ACT_ICMA,
    years: int = 10,
) -> BondSpec:
    return BondSpec(
        isin="INV_BULLET",
        issue_date=date(2025, 1, 15),
        maturity_date=date(2025 + years, 1, 15),
        coupon_rate=cpn,
        frequency=freq,
        day_count=dc,
        business_day_convention=BusinessDayConvention.UNADJUSTED,
        face_value=face,
        currency="INR",
    )


def test_par_identity_and_clean_dirty_accrued_identities() -> None:
    pricer = ExactDecimalPricer()
    spec = _bullet(face=Decimal("100000"), cpn=Decimal("0.0725"))

    # Par identity on issue/coupon date
    res_par = pricer.price_from_yield(spec, date(2025, 1, 15), Decimal("0.0725"))
    assert abs(res_par.clean_price_per_100.amount - Decimal("100")) < Decimal("1e-35")
    assert res_par.accrued_per_100.amount == Decimal(0)
    assert res_par.clean_cash.amount == Decimal("100000")

    # Clean + Accrued == Dirty identity mid-period (both PricePer100 and CashAmount)
    mid_settle = date(2025, 4, 15)
    res_mid = pricer.price_from_yield(spec, mid_settle, Decimal("0.0680"))
    assert isinstance(res_mid.clean_price_per_100, PricePer100)
    assert isinstance(res_mid.dirty_price_per_100, PricePer100)
    assert isinstance(res_mid.clean_cash, CashAmount)
    assert isinstance(res_mid.dirty_cash, CashAmount)

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        assert abs(
            (res_mid.dirty_price_per_100.amount - res_mid.clean_price_per_100.amount)
            - res_mid.accrued_per_100.amount
        ) < Decimal("1e-46")
        assert abs(
            (res_mid.dirty_cash.amount - res_mid.clean_cash.amount) - res_mid.accrued_cash.amount
        ) < Decimal("1e-43")
    assert res_mid.accrued_per_100.amount > Decimal(0)

    # Zero accrued on dated_date; zero-coupon always zero accrued
    assert pricer.accrued_interest_per_100(spec, date(2025, 1, 15)).amount == Decimal(0)
    zero_spec = BondSpec(
        isin="ZERO01",
        issue_date=date(2025, 1, 15),
        maturity_date=date(2030, 1, 15),
        coupon_rate=Decimal("0"),
        frequency=Frequency.ZERO,
        day_count=DayCountConvention.ACT_365F,
        bond_type=Tier1BondType.ZERO_COUPON,
    )
    assert pricer.accrued_interest_per_100(zero_spec, mid_settle).amount == Decimal(0)


def test_scaling_invariance_and_cash_vs_price_per_100() -> None:
    pricer = ExactDecimalPricer()
    spec_100 = _bullet(face=Decimal("100"), cpn=Decimal("0.08"))
    scale = Decimal("2500")
    spec_scaled = _bullet(face=Decimal("250000"), cpn=Decimal("0.08"))
    settle = date(2025, 5, 12)
    ytm = Decimal("0.0715")

    r1 = pricer.price_from_yield(spec_100, settle, ytm)
    r2 = pricer.price_from_yield(spec_scaled, settle, ytm)

    # Per-100 quotes & risk ratios MUST be strictly invariant to face_value scaling
    assert r1.dirty_price_per_100 == r2.dirty_price_per_100
    assert r1.clean_price_per_100 == r2.clean_price_per_100
    assert r1.accrued_per_100 == r2.accrued_per_100
    assert r1.dv01_per_100 == r2.dv01_per_100
    assert r1.macaulay_duration == r2.macaulay_duration
    assert r1.modified_duration == r2.modified_duration
    assert r1.convexity == r2.convexity

    # CashAmounts MUST scale by exact factor face_value / 100
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        assert abs(r2.dirty_cash.amount - r1.dirty_cash.amount * scale) < Decimal("1e-40")
        assert abs(r2.clean_cash.amount - r1.clean_cash.amount * scale) < Decimal("1e-40")
        assert abs(r2.accrued_cash.amount - r1.accrued_cash.amount * scale) < Decimal("1e-40")
        assert abs(r2.dv01_cash.amount - r1.dv01_cash.amount * scale) < Decimal("1e-40")


def test_negative_near_boundary_yields_and_roundtrip() -> None:
    pricer = ExactDecimalPricer()
    spec = _bullet(cpn=Decimal("0.04"), years=15)
    settle = date(2025, 4, 21)

    for comp in (Compounding.PERIODIC, Compounding.CONTINUOUS, Compounding.SIMPLE):
        # Negative, zero, and positive yields
        for y_str in ("-0.025", "-0.005", "0", "0.065", "0.35"):
            if comp == Compounding.SIMPLE and Decimal(y_str) <= Decimal("-0.06"):
                continue
            y = Decimal(y_str)
            res = pricer.price_from_yield(spec, settle, y, compounding=comp)
            y_rt = pricer.yield_from_price(
                spec, settle, res.clean_price_per_100, is_clean=True, compounding=comp
            )
            assert abs(y_rt - y) < Decimal("1e-18")

    # Near-boundary periodic yield close to -m (-2.0 for semi-annual)
    near_bound = Decimal("-1.95")
    res_nb = pricer.price_from_yield(spec, settle, near_bound, compounding=Compounding.PERIODIC)
    y_nb = pricer.yield_from_price(spec, settle, res_nb.clean_price_per_100, compounding=Compounding.PERIODIC)
    assert abs(y_nb - near_bound) < Decimal("1e-18")

    # Singularity at y <= -m rejected cleanly
    with pytest.raises(PricingConvergenceError):
        pricer.price_from_yield(spec, settle, Decimal("-2.0"), compounding=Compounding.PERIODIC)

    # Settlement at or after maturity rejected cleanly
    with pytest.raises(TermSheetValidationError):
        pricer.price_from_yield(spec, spec.maturity_date, Decimal("0.05"))


def test_batch_determinism_across_1_2_and_4_workers() -> None:
    specs = [
        _bullet(face=Decimal("1000"), cpn=Decimal("0.06") + Decimal(i) * Decimal("0.001"), years=3 + (i % 7))
        for i in range(40)
    ]
    yields = [Decimal("0.055") + Decimal(i) * Decimal("0.0005") for i in range(40)]
    settle = date(2025, 6, 1)

    r1 = price_batch_decimal(specs, settle, yields, workers=1)
    r2 = price_batch_decimal(specs, settle, yields, workers=2)
    r4 = price_batch_decimal(specs, settle, yields, workers=4)

    assert len(r1) == 40
    assert r1 == r2
    assert r1 == r4


def test_cli_and_reproducible_benchmark_smoke() -> None:
    from bond_engine.cli import main
    from bond_engine.schedule import clear_schedule_cache, generate_schedule_cached

    spec = _bullet()
    clear_schedule_cache()
    s1 = generate_schedule_cached(spec)
    s2 = generate_schedule_cached(spec)
    assert s1 == s2

    exit_code = main(["--n-bonds", "24", "--repetitions", "1", "--raw-json"])
    assert exit_code == 0


@given(
    y1=st.decimals(min_value="-0.03", max_value="0.25", places=4),
    dy=st.decimals(min_value="0.0005", max_value="0.08", places=4),
    cpn=st.decimals(min_value="0.01", max_value="0.14", places=4),
    years=st.integers(min_value=2, max_value=25),
    comp=st.sampled_from([Compounding.PERIODIC, Compounding.CONTINUOUS]),
)
@settings(max_examples=80)
def test_property_monotonic_price_yield_and_positive_convexity(
    y1: Decimal, dy: Decimal, cpn: Decimal, years: int, comp: Compounding
) -> None:
    y2 = y1 + dy
    y_mid = (y1 + y2) / Decimal(2)
    spec = _bullet(cpn=cpn, years=years)
    settle = date(2025, 4, 10)
    pricer = ExactDecimalPricer()

    r1 = pricer.price_from_yield(spec, settle, y1, compounding=comp)
    r2 = pricer.price_from_yield(spec, settle, y2, compounding=comp)
    rm = pricer.price_from_yield(spec, settle, y_mid, compounding=comp)

    assert r1.dirty_price_per_100.amount > r2.dirty_price_per_100.amount > Decimal(0)
    assert r1.modified_duration > Decimal(0)
    assert r1.convexity > Decimal(0)
    assert rm.dirty_price_per_100.amount < (
        r1.dirty_price_per_100.amount + r2.dirty_price_per_100.amount
    ) / Decimal(2)
    # Principal conservation on Tier 1 schedule
    sched = generate_schedule(spec)
    assert sum((cf.principal_cash.amount for cf in sched), Decimal(0)) == spec.face_value
