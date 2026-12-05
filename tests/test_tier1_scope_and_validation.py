"""Tier 1 scope enforcement, explicit Tier 2 rejections, and strict Pydantic validation tests."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError

from bond_engine.experimental import require_tier2_enabled
from bond_engine.pricer import ExactDecimalPricer
from bond_engine.schedule import generate_schedule
from bond_engine.types import (
    BondSpec,
    CashAmount,
    DayCountConvention,
    Frequency,
    PricePer100,
    TermSheetValidationError,
    UnsupportedConventionError,
)


def _base_kwargs() -> dict[str, Any]:
    return {
        "isin": "TIER1_TEST",
        "issue_date": date(2025, 1, 15),
        "maturity_date": date(2030, 1, 15),
        "coupon_rate": Decimal("0.07"),
        "frequency": Frequency.SEMI_ANNUAL,
        "day_count": DayCountConvention.ACT_ACT_ICMA,
    }


def test_tier2_conventions_raise_unsupported_convention_error() -> None:
    # 1. Floating-rate bonds
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), bond_type="FLOATING")
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), floating_spread=Decimal("0.01"))
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), floating_index="MIBOR")

    # 2. Callable and putable bonds
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), is_callable=True)
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), is_puttable=True)
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), call_schedule=((date(2027, 1, 15), Decimal("100")),))

    # 3. Inflation-linked bonds
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), is_inflation_linked=True)
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), inflation_index="CPI")

    # 4. Step-up coupons
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), coupon_steps=((date(2027, 1, 15), Decimal("0.08")),))

    # 5. Perpetual bonds
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), is_perpetual=True)

    # 6. Defaulted bonds
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), is_defaulted=True)

    # 7. Ex-coupon periods
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), ex_coupon_days=5)
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), ex_dividend_days=5)

    # 8. Amortization schedules
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), amortization_schedule=((date(2028, 1, 15), Decimal("0.5")),))

    # 9. Short and long stubs (explicit attributes OR misaligned schedule)
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), stub_rule="SHORT_FIRST")
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), first_coupon_date=date(2025, 4, 15))
    misaligned = BondSpec(
        isin="STUB_MISALIGNED",
        issue_date=date(2025, 2, 1),
        maturity_date=date(2030, 1, 15),
        coupon_rate=Decimal("0.07"),
        frequency=Frequency.SEMI_ANNUAL,
    )
    with pytest.raises(UnsupportedConventionError):
        generate_schedule(misaligned)

    # 10. Discount-curve pricing
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), discount_curve={"tenors": [1, 2]})
    pricer = ExactDecimalPricer()
    spec = BondSpec(**_base_kwargs())
    with pytest.raises(UnsupportedConventionError):
        pricer.price_from_curve(spec, date(2025, 3, 1), curve={})

    # Unsupported business day convention
    with pytest.raises(UnsupportedConventionError):
        BondSpec(**_base_kwargs(), business_day_convention="MODIFIED_PRECEDING")

    # Quarantined experimental module gate
    with pytest.raises(UnsupportedConventionError):
        require_tier2_enabled("curve_bootstrap")


def test_strict_pydantic_rejects_floats_and_invalid_inputs() -> None:
    # Binary floats rejected everywhere
    bad_float: Any = 0.07
    bad_price: Any = 100.0
    with pytest.raises((ValidationError, TypeError)):
        BondSpec(
            isin="FLOAT_CPN",
            issue_date=date(2025, 1, 15),
            maturity_date=date(2030, 1, 15),
            coupon_rate=bad_float,
        )
    with pytest.raises((ValidationError, TypeError)):
        PricePer100(amount=bad_price)
    with pytest.raises((ValidationError, TypeError)):
        CashAmount(amount=bad_price)

    pricer = ExactDecimalPricer()
    spec = BondSpec(**_base_kwargs())
    with pytest.raises(TypeError):
        pricer.price_from_yield(spec, date(2025, 3, 1), bad_float)
    with pytest.raises(TypeError):
        pricer.yield_from_price(spec, date(2025, 3, 1), bad_price)

    # Extra fields, datetime instead of date, NaN, invalid dates, negative face/coupon
    with pytest.raises(ValidationError):
        BondSpec(**_base_kwargs(), unknown_field=123)
    bad_dt: Any = datetime(2025, 1, 15)
    with pytest.raises((ValidationError, TypeError)):
        BondSpec(
            isin="DT_BAD",
            issue_date=bad_dt,
            maturity_date=date(2030, 1, 15),
            coupon_rate=Decimal("0.07"),
        )
    bad_nan: Any = "NaN"
    with pytest.raises(ValidationError):
        PricePer100(amount=bad_nan)
    with pytest.raises(TermSheetValidationError):
        BondSpec(
            isin="ZERO_WITH_CPN",
            issue_date=date(2025, 1, 15),
            maturity_date=date(2030, 1, 15),
            coupon_rate=Decimal("0.05"),
            frequency=Frequency.ZERO,
        )
    with pytest.raises(TermSheetValidationError):
        BondSpec(
            isin="MAT_BEFORE_ISSUE",
            issue_date=date(2030, 1, 15),
            maturity_date=date(2025, 1, 15),
            coupon_rate=Decimal("0.05"),
        )
    with pytest.raises(TermSheetValidationError):
        BondSpec(
            isin="NEG_FACE",
            issue_date=date(2025, 1, 15),
            maturity_date=date(2030, 1, 15),
            coupon_rate=Decimal("0.05"),
            face_value=Decimal("-100"),
        )
