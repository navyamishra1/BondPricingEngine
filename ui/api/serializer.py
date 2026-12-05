"""Canonical fixed-point Decimal50 JSON serializer and unit/calendar helpers."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP, localcontext
from functools import lru_cache
import json
import subprocess
from typing import Any

from fastapi.responses import JSONResponse

from bond_engine.calendars import WEEKEND_CALENDAR, HolidayCalendar
from bond_engine.types import PRECISION_DIGITS


@lru_cache(maxsize=1)
def get_engine_git_sha() -> str:
    try:
        sha = subprocess.check_output(
            ["git", "rev-parse", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return sha or "unknown"
    except Exception:
        return "unknown"


def format_decimal_fixed(value: Decimal) -> str:
    """Format Decimal as fixed-point string without scientific notation or trailing zeros."""
    if value == Decimal(0):
        return "0"
    s = format(value, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s or "0"


def round_decimal_fixed(value: Decimal, dp: int, mode: str) -> str:
    """Round Decimal in explicit prec=50 context and preserve exact fixed decimal places."""
    rounding_flag = ROUND_HALF_EVEN if mode == "HALF_EVEN" else ROUND_HALF_UP
    quant = Decimal("1") if dp == 0 else Decimal(f"1e-{dp}")
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        rounded = value.quantize(quant, rounding=rounding_flag)
    return format(rounded, "f")


def format_compact_decimal(
    value: Decimal,
    *,
    max_dp: int = 4,
    min_dp: int = 2,
    mode: str = "HALF_EVEN",
) -> str:
    """Format Decimal for compact UI display in prec=50 without dropping trailing zeros below min_dp."""
    rounded_str = round_decimal_fixed(value, max_dp, mode)
    if "." not in rounded_str or max_dp <= min_dp:
        return rounded_str
    int_part, frac_part = rounded_str.split(".", 1)
    trimmed_frac = frac_part.rstrip("0")
    if len(trimmed_frac) < min_dp:
        trimmed_frac = frac_part[:min_dp]
    return f"{int_part}.{trimmed_frac}" if trimmed_frac else int_part


def scale_rate_to_fraction(raw: Decimal, unit: str) -> Decimal:
    """Convert FRACTION, PERCENT, or BPS Decimal string to annual fraction in Decimal50."""
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        if unit == "FRACTION":
            return raw
        if unit == "PERCENT":
            return raw / Decimal(100)
        if unit == "BPS":
            return raw / Decimal(10_000)
    raise ValueError(f"Unsupported rate unit: {unit!r}")


def fraction_to_percent(fraction: Decimal) -> Decimal:
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        return fraction * Decimal(100)


def step_t_plus_settlement(
    trade_date: date,
    t_plus: int,
    calendar: HolidayCalendar | None = None,
) -> date:
    """Advance `trade_date` by `t_plus` business days using HolidayCalendar.is_business_day."""
    cal = calendar or WEEKEND_CALENDAR
    if t_plus == 0:
        cur = trade_date
        while not cal.is_business_day(cur):
            cur += timedelta(days=1)
        return cur
    cur = trade_date
    remaining = t_plus
    while remaining > 0:
        cur += timedelta(days=1)
        if cal.is_business_day(cur):
            remaining -= 1
    return cur


class CanonicalJSONResponse(JSONResponse):
    """JSONResponse with deterministic sorted keys."""

    def render(self, content: Any) -> bytes:
        return json.dumps(
            content,
            ensure_ascii=False,
            allow_nan=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
