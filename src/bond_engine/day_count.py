"""Exact 50-digit Decimal implementations of all eight ISDA/ICMA/SIA day-count conventions."""

from __future__ import annotations

import calendar as pycal
from datetime import date
from decimal import Decimal, localcontext

from bond_engine.calendars import is_end_of_month
from bond_engine.types import PRECISION_DIGITS, DayCountConvention, Frequency

_D360 = Decimal(360)
_D365 = Decimal(365)
_D366 = Decimal(366)


def _is_last_day_of_feb(d: date) -> bool:
    return d.month == 2 and is_end_of_month(d)


def _act_act_isda_decimal(start: date, end: date) -> Decimal:
    if start == end:
        return Decimal(0)
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        if start.year == end.year:
            denom = _D366 if pycal.isleap(start.year) else _D365
            return Decimal((end - start).days) / denom

        total = Decimal(0)
        year_end = date(start.year + 1, 1, 1)
        denom_first = _D366 if pycal.isleap(start.year) else _D365
        total += Decimal((year_end - start).days) / denom_first

        total += Decimal(end.year - start.year - 1)

        year_start = date(end.year, 1, 1)
        denom_last = _D366 if pycal.isleap(end.year) else _D365
        total += Decimal((end - year_start).days) / denom_last
        return total


def _act_act_icma_decimal(
    start: date,
    end: date,
    ref_start: date | None,
    ref_end: date | None,
    frequency: Frequency,
) -> Decimal:
    if start == end:
        return Decimal(0)
    eff_freq = Frequency.ANNUAL if frequency == Frequency.ZERO else frequency
    r_start = ref_start if ref_start is not None else start
    r_end = ref_end if ref_end is not None else end
    if r_end <= r_start:
        raise ValueError(f"ICMA ref_end ({r_end}) must follow ref_start ({r_start}).")
    if start < r_start or end > r_end:
        raise ValueError(
            f"Tier 1 ICMA period [{start}, {end}] must lie within "
            f"regular reference period [{r_start}, {r_end}]."
        )
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        ref_days = (r_end - r_start).days
        return Decimal((end - start).days) / (Decimal(eff_freq.value) * Decimal(ref_days))


def day_count_fraction_decimal(
    start: date,
    end: date,
    convention: DayCountConvention,
    *,
    ref_start: date | None = None,
    ref_end: date | None = None,
    frequency: Frequency = Frequency.SEMI_ANNUAL,
    is_termination_date: bool = False,
) -> Decimal:
    """Compute exact 50-digit Decimal day-count fraction for [start, end)."""
    if end < start:
        raise ValueError(f"end date ({end}) cannot precede start date ({start}).")
    if start == end:
        return Decimal(0)

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        if convention == DayCountConvention.ACT_360:
            return Decimal((end - start).days) / _D360

        if convention == DayCountConvention.ACT_365F:
            return Decimal((end - start).days) / _D365

        if convention == DayCountConvention.ACT_ACT_ISDA:
            return _act_act_isda_decimal(start, end)

        if convention == DayCountConvention.ACT_ACT_ICMA:
            return _act_act_icma_decimal(
                start,
                end,
                ref_start=ref_start,
                ref_end=ref_end,
                frequency=frequency,
            )

        y1, m1, d1 = start.year, start.month, start.day
        y2, m2, d2 = end.year, end.month, end.day

        if convention == DayCountConvention.THIRTY_360_US:
            # SIA / NASD 30/360 US with February EOM adjustment
            if _is_last_day_of_feb(start):
                if _is_last_day_of_feb(end):
                    d2 = 30
                d1 = 30
            if d1 == 31:
                d1 = 30
            if d2 == 31 and d1 in (30, 31):
                d2 = 30
            days_360 = 360 * (y2 - y1) + 30 * (m2 - m1) + (d2 - d1)
            return Decimal(days_360) / _D360

        if convention == DayCountConvention.THIRTY_360_BOND_BASIS:
            # ISDA 2006 Section 4.16(f) 30/360 Bond Basis (no February EOM adjustment)
            if d1 == 31:
                d1 = 30
            if d2 == 31 and d1 == 30:
                d2 = 30
            days_360 = 360 * (y2 - y1) + 30 * (m2 - m1) + (d2 - d1)
            return Decimal(days_360) / _D360

        if convention == DayCountConvention.THIRTY_E_360:
            # Eurobond Basis (ICMA)
            if d1 == 31:
                d1 = 30
            if d2 == 31:
                d2 = 30
            days_360 = 360 * (y2 - y1) + 30 * (m2 - m1) + (d2 - d1)
            return Decimal(days_360) / _D360

        if convention == DayCountConvention.THIRTY_E_360_ISDA:
            # ISDA 2006 Section 4.16(h) 30E/360 ISDA
            if d1 == 31 or _is_last_day_of_feb(start):
                d1 = 30
            if d2 == 31 or (_is_last_day_of_feb(end) and not is_termination_date):
                d2 = 30
            days_360 = 360 * (y2 - y1) + 30 * (m2 - m1) + (d2 - d1)
            return Decimal(days_360) / _D360

    raise ValueError(f"Unsupported DayCountConvention: {convention}")
