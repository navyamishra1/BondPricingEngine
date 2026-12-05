"""Tier 1 deterministic regular and zero-coupon cash-flow schedule generator."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from functools import lru_cache

from bond_engine.calendars import HolidayCalendar, add_months, get_calendar
from bond_engine.day_count import day_count_fraction_decimal
from bond_engine.types import (
    PRECISION_DIGITS,
    BondSpec,
    BusinessDayConvention,
    CashAmount,
    CashFlow,
    Frequency,
    UnsupportedConventionError,
)


def _generate_regular_unadjusted_dates(spec: BondSpec) -> list[date]:
    dated = spec.dated_date
    assert dated is not None
    maturity = spec.maturity_date

    if spec.frequency == Frequency.ZERO:
        return [dated, maturity]

    months = spec.frequency.months_per_period
    rev_dates: list[date] = [maturity]
    step = 1
    while True:
        prev = add_months(maturity, -months * step, preserve_eom=spec.end_of_month)
        if prev == dated:
            rev_dates.append(dated)
            break
        if prev < dated:
            raise UnsupportedConventionError(
                f"Dates {dated} -> {maturity} do not form a regular {spec.frequency.name} schedule; "
                "short/long stub periods are excluded from Tier 1 scope."
            )
        rev_dates.append(prev)
        step += 1

    rev_dates.reverse()
    return rev_dates


def generate_schedule(
    spec: BondSpec,
    custom_calendar: HolidayCalendar | None = None,
) -> tuple[CashFlow, ...]:
    """Generate the exact 50-digit Decimal Tier 1 cash-flow schedule."""
    cal = get_calendar(spec.calendar_name, custom_calendar=custom_calendar)
    bdc = spec.business_day_convention
    assert isinstance(bdc, BusinessDayConvention)
    unadj_dates = _generate_regular_unadjusted_dates(spec)
    num_periods = len(unadj_dates) - 1
    flows: list[CashFlow] = []

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        notional_cash = CashAmount(amount=spec.face_value, currency=spec.currency)

        for idx in range(num_periods):
            u_start = unadj_dates[idx]
            u_end = unadj_dates[idx + 1]
            is_last = idx == num_periods - 1
            pay_date = cal.adjust(u_end, bdc)

            dcf = day_count_fraction_decimal(
                u_start,
                u_end,
                spec.day_count,
                ref_start=u_start,
                ref_end=u_end,
                frequency=spec.frequency,
                is_termination_date=is_last,
            )

            eff_rate = Decimal(0) if spec.frequency == Frequency.ZERO else spec.coupon_rate
            cpn_amt = spec.face_value * eff_rate * dcf
            prin_amt = spec.face_value if is_last else Decimal(0)
            tot_amt = cpn_amt + prin_amt

            flows.append(
                CashFlow(
                    period_index=idx + 1,
                    accrual_start=u_start,
                    accrual_end=u_end,
                    payment_date=pay_date,
                    ref_start=u_start,
                    ref_end=u_end,
                    coupon_rate=eff_rate,
                    notional=notional_cash,
                    day_count_fraction=dcf,
                    coupon_cash=CashAmount(amount=cpn_amt, currency=spec.currency),
                    principal_cash=CashAmount(amount=prin_amt, currency=spec.currency),
                    total_cash=CashAmount(amount=tot_amt, currency=spec.currency),
                )
            )

    return tuple(flows)


@lru_cache(maxsize=8192)
def _cached_schedule_by_key(
    isin: str,
    issue_date: date,
    dated_date: date,
    maturity_date: date,
    coupon_rate: Decimal,
    frequency: Frequency,
    day_count_val: str,
    bdc: BusinessDayConvention,
    calendar_name: str,
    face_value: Decimal,
    currency: str,
    end_of_month: bool,
    custom_calendar: HolidayCalendar | None,
) -> tuple[CashFlow, ...]:
    from bond_engine.types import DayCountConvention

    spec = BondSpec(
        isin=isin,
        issue_date=issue_date,
        dated_date=dated_date,
        maturity_date=maturity_date,
        coupon_rate=coupon_rate,
        frequency=frequency,
        day_count=DayCountConvention(day_count_val),
        business_day_convention=bdc,
        calendar_name=calendar_name,
        face_value=face_value,
        currency=currency,
        end_of_month=end_of_month,
    )
    return generate_schedule(spec, custom_calendar=custom_calendar)


def generate_schedule_cached(
    spec: BondSpec,
    custom_calendar: HolidayCalendar | None = None,
) -> tuple[CashFlow, ...]:
    """LRU-cached wrapper over `generate_schedule` for repeated schedule lookups."""
    assert spec.dated_date is not None
    bdc = spec.business_day_convention
    assert isinstance(bdc, BusinessDayConvention)
    return _cached_schedule_by_key(
        spec.isin,
        spec.issue_date,
        spec.dated_date,
        spec.maturity_date,
        spec.coupon_rate,
        spec.frequency,
        spec.day_count.value,
        bdc,
        spec.calendar_name,
        spec.face_value,
        spec.currency,
        spec.end_of_month,
        custom_calendar,
    )


def clear_schedule_cache() -> None:
    """Clear the schedule LRU cache."""
    _cached_schedule_by_key.cache_clear()
