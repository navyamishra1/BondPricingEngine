"""Byte-for-byte pricing & YTM parity tests across 24 seeded Tier 1 cases."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
import random

from fastapi.testclient import TestClient
import pytest

from bond_engine.pricer import ExactDecimalPricer
from bond_engine.types import (
    BondSpec,
    BusinessDayConvention,
    Compounding,
    DayCountConvention,
    Frequency,
    PricePer100,
    Tier1BondType,
)
from ui.api.app import app
from ui.api.serializer import format_decimal_fixed, fraction_to_percent

client = TestClient(app)
_PRICER = ExactDecimalPricer()


def _seeded_cases(seed: int = 42, count: int = 24) -> list[dict]:
    rng = random.Random(seed)
    dcs = list(DayCountConvention)
    bdcs = list(BusinessDayConvention)
    freqs = [Frequency.ANNUAL, Frequency.SEMI_ANNUAL, Frequency.QUARTERLY, Frequency.ZERO]
    cases = []
    for i in range(count):
        dc = dcs[i % len(dcs)]
        bdc = bdcs[i % len(bdcs)]
        freq = freqs[i % len(freqs)]
        is_zero = freq == Frequency.ZERO
        years = rng.randint(2, 12)
        cpn_frac = Decimal("0") if is_zero else Decimal(rng.randint(400, 950)) / Decimal(10_000)
        ytm_frac = Decimal(rng.randint(350, 1050)) / Decimal(10_000)
        face = Decimal(rng.choice([100, 1000, 100000]))
        quote_mode = "CLEAN_PRICE" if (i % 3 == 2) else "YIELD"
        cases.append(
            {
                "isin": f"PARITY_{i + 1:02d}",
                "bond_type": Tier1BondType.ZERO_COUPON if is_zero else Tier1BondType.FIXED_BULLET,
                "face_value": face,
                "coupon_frac": cpn_frac,
                "ytm_frac": ytm_frac,
                "frequency": freq,
                "day_count": dc,
                "bdc": bdc,
                "issue_date": date(2025, 1, 15),
                "maturity_date": date(2025 + years, 1, 15),
                "settle_date": date(2025, 4, 15),
                "quote_mode": quote_mode,
            }
        )
    return cases


@pytest.mark.parametrize("case", _seeded_cases(), ids=lambda c: c["isin"])
def test_api_exact_decimal_parity_with_backend_engine(case: dict) -> None:
    spec = BondSpec(
        isin=case["isin"],
        bond_type=case["bond_type"],
        currency="INR",
        face_value=case["face_value"],
        coupon_rate=case["coupon_frac"],
        frequency=case["frequency"],
        day_count=case["day_count"],
        business_day_convention=case["bdc"],
        issue_date=case["issue_date"],
        maturity_date=case["maturity_date"],
    )
    direct = _PRICER.price_from_yield(
        spec,
        case["settle_date"],
        case["ytm_frac"],
        compounding=Compounding.PERIODIC,
    )

    if case["quote_mode"] == "CLEAN_PRICE":
        solved = _PRICER.yield_from_price(
            spec,
            case["settle_date"],
            PricePer100(amount=direct.clean_price_per_100.amount),
            is_clean=True,
            compounding=Compounding.PERIODIC,
        )
        direct_ref = _PRICER.price_from_yield(spec, case["settle_date"], solved, compounding=Compounding.PERIODIC)
        qt_payload = {
            "quote_type": "CLEAN_PRICE",
            "value": format_decimal_fixed(direct.clean_price_per_100.amount),
            "compounding": "PERIODIC",
        }
    else:
        direct_ref = direct
        qt_payload = {
            "quote_type": "YIELD",
            "value": format_decimal_fixed(fraction_to_percent(case["ytm_frac"])),
            "yield_unit": "PERCENT",
            "compounding": "PERIODIC",
        }

    payload = {
        "term_sheet": {
            "isin": case["isin"],
            "bond_type": case["bond_type"].value,
            "currency": "INR",
            "face_value": format_decimal_fixed(case["face_value"]),
            "coupon_rate": format_decimal_fixed(fraction_to_percent(case["coupon_frac"])),
            "coupon_rate_unit": "PERCENT",
            "frequency": case["frequency"].value,
            "day_count": case["day_count"].value,
            "issue_date": case["issue_date"].isoformat(),
            "maturity_date": case["maturity_date"].isoformat(),
        },
        "settlement": {
            "mode": "EXPLICIT",
            "settlement_date": case["settle_date"].isoformat(),
            "business_day_convention": case["bdc"].value,
            "calendar_mode": "WEEKEND",
        },
        "quote": qt_payload,
    }
    res = client.post("/api/v1/price", json=payload)
    assert res.status_code == 200
    body = res.json()

    # Exact byte-for-byte string parity with ExactDecimalPricer
    assert body["price_per_100"]["clean"]["exact"] == format_decimal_fixed(direct_ref.clean_price_per_100.amount)
    assert body["price_per_100"]["dirty"]["exact"] == format_decimal_fixed(direct_ref.dirty_price_per_100.amount)
    assert body["price_per_100"]["accrued"]["exact"] == format_decimal_fixed(direct_ref.accrued_per_100.amount)
    assert body["cash_amount"]["clean"]["exact"] == format_decimal_fixed(direct_ref.clean_cash.amount)
    assert body["cash_amount"]["dirty"]["exact"] == format_decimal_fixed(direct_ref.dirty_cash.amount)
    assert body["cash_amount"]["accrued"]["exact"] == format_decimal_fixed(direct_ref.accrued_cash.amount)
    assert body["yield"]["fraction"] == format_decimal_fixed(direct_ref.ytm)
