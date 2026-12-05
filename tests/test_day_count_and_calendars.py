"""Hand-derived and property-based tests for all 8 day-count conventions & calendars."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, localcontext

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from bond_engine.calendars import WEEKEND_CALENDAR, HolidayCalendar, add_months, get_calendar, is_end_of_month
from bond_engine.day_count import day_count_fraction_decimal
from bond_engine.types import (
    PRECISION_DIGITS,
    BusinessDayConvention,
    CalendarValidationError,
    DayCountConvention,
    Frequency,
    UnsupportedConventionError,
)


def test_hand_derived_all_eight_day_count_conventions() -> None:
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS

        # 1. ACT/360: 2025-01-15 -> 2025-07-15 is 181 actual days
        assert day_count_fraction_decimal(
            date(2025, 1, 15), date(2025, 7, 15), DayCountConvention.ACT_360
        ) == Decimal(181) / Decimal(360)

        # 2. ACT/365F: 2024-01-01 -> 2025-01-01 is 366 actual days / 365 (Fixed)
        assert day_count_fraction_decimal(
            date(2024, 1, 1), date(2025, 1, 1), DayCountConvention.ACT_365F
        ) == Decimal(366) / Decimal(365)

        # 3. ACT/ACT_ISDA: cross-year leap (2024) -> non-leap (2025) + century 2100 non-leap
        dcf_isda = day_count_fraction_decimal(
            date(2024, 7, 1), date(2025, 7, 1), DayCountConvention.ACT_ACT_ISDA
        )
        expected_isda = Decimal(184) / Decimal(366) + Decimal(181) / Decimal(365)
        assert abs(dcf_isda - expected_isda) < Decimal("1e-48")
        assert day_count_fraction_decimal(
            date(2100, 1, 1), date(2100, 7, 1), DayCountConvention.ACT_ACT_ISDA
        ) == Decimal(181) / Decimal(365)

        # 4. ACT/ACT_ICMA: regular semi-annual = 0.5; mid-period accrual = 92 / (2 * 183)
        assert day_count_fraction_decimal(
            date(2025, 6, 15),
            date(2025, 12, 15),
            DayCountConvention.ACT_ACT_ICMA,
            ref_start=date(2025, 6, 15),
            ref_end=date(2025, 12, 15),
            frequency=Frequency.SEMI_ANNUAL,
        ) == Decimal("0.5")
        assert day_count_fraction_decimal(
            date(2025, 6, 15),
            date(2025, 9, 15),
            DayCountConvention.ACT_ACT_ICMA,
            ref_start=date(2025, 6, 15),
            ref_end=date(2025, 12, 15),
            frequency=Frequency.SEMI_ANNUAL,
        ) == Decimal(92) / Decimal(2 * 183)

        # 5-8: Contrast all four 30/360 conventions on 2025-02-28 -> 2025-03-31:
        d1, d2 = date(2025, 2, 28), date(2025, 3, 31)
        # 5. 30/360_US (SIA): d1 (Feb 28 EOM) -> 30; d2 (31 with d1==30) -> 30 => 30/360
        assert day_count_fraction_decimal(d1, d2, DayCountConvention.THIRTY_360_US) == Decimal(30) / Decimal(
            360
        )
        # 6. 30/360_BOND_BASIS (ISDA 4.16f, NO Feb EOM): d1=28, d2=31 (d1 != 30) => 33/360
        assert day_count_fraction_decimal(d1, d2, DayCountConvention.THIRTY_360_BOND_BASIS) == Decimal(
            33
        ) / Decimal(360)
        # 7. 30E/360 (Eurobond): d1=28, d2=30 => 32/360
        assert day_count_fraction_decimal(d1, d2, DayCountConvention.THIRTY_E_360) == Decimal(32) / Decimal(
            360
        )
        # 8. 30E/360_ISDA: d1 (Feb EOM)->30, d2 (31)->30 => 30/360;
        # and termination-date edge 2025-01-31 -> 2025-02-28: non-term=30/360 vs term=28/360
        assert day_count_fraction_decimal(
            date(2025, 1, 31),
            date(2025, 2, 28),
            DayCountConvention.THIRTY_E_360_ISDA,
            is_termination_date=False,
        ) == Decimal(30) / Decimal(360)
        assert day_count_fraction_decimal(
            date(2025, 1, 31),
            date(2025, 2, 28),
            DayCountConvention.THIRTY_E_360_ISDA,
            is_termination_date=True,
        ) == Decimal(28) / Decimal(360)


def test_calendars_weekend_and_caller_supplied_provenance() -> None:
    # Weekend-only calendar
    assert WEEKEND_CALENDAR.adjust(date(2026, 10, 31), BusinessDayConvention.UNADJUSTED) == date(2026, 10, 31)
    assert WEEKEND_CALENDAR.adjust(date(2026, 10, 31), BusinessDayConvention.FOLLOWING) == date(2026, 11, 2)
    assert WEEKEND_CALENDAR.adjust(date(2026, 10, 31), BusinessDayConvention.MODIFIED_FOLLOWING) == date(
        2026, 10, 30
    )
    assert WEEKEND_CALENDAR.adjust(date(2026, 11, 1), BusinessDayConvention.PRECEDING) == date(2026, 10, 30)

    # Invented national holiday calendars must NOT exist implicitly
    for forbidden in ("INDIA_CCIL", "US_SIFMA", "TARGET2"):
        with pytest.raises(CalendarValidationError):
            get_calendar(forbidden)

    # Caller-supplied calendar requires sorted, unique dates and explicit provenance
    custom = HolidayCalendar(
        name="CUSTOM_TEST",
        provenance="Unit test holiday fixture v1",
        holidays=(date(2026, 1, 1), date(2026, 12, 25)),
    )
    assert get_calendar("CUSTOM_TEST", custom_calendar=custom).adjust(
        date(2026, 1, 1), BusinessDayConvention.FOLLOWING
    ) == date(2026, 1, 2)

    with pytest.raises(CalendarValidationError):
        HolidayCalendar(name="NO_PROV", provenance="   ", holidays=(date(2026, 1, 1),))
    with pytest.raises(CalendarValidationError):
        HolidayCalendar(name="DUP", provenance="test", holidays=(date(2026, 1, 1), date(2026, 1, 1)))
    with pytest.raises(CalendarValidationError):
        HolidayCalendar(name="UNSORTED", provenance="test", holidays=(date(2026, 5, 1), date(2026, 1, 1)))

    # Unsupported business day convention rejected explicitly
    with pytest.raises(UnsupportedConventionError):
        WEEKEND_CALENDAR.adjust(date(2026, 1, 1), "MODIFIED_PRECEDING")  # type: ignore[arg-type]

    assert is_end_of_month(date(2024, 2, 29))
    assert add_months(date(2024, 2, 29), 12, preserve_eom=True) == date(2025, 2, 28)


@given(
    start=st.dates(min_value=date(1990, 1, 1), max_value=date(2080, 12, 31)),
    d1_off=st.integers(min_value=0, max_value=1500),
    d2_off=st.integers(min_value=0, max_value=1500),
    conv=st.sampled_from(
        [
            DayCountConvention.ACT_360,
            DayCountConvention.ACT_365F,
            DayCountConvention.ACT_ACT_ISDA,
        ]
    ),
)
@settings(max_examples=100)
def test_property_day_count_additivity_and_bounds(
    start: date, d1_off: int, d2_off: int, conv: DayCountConvention
) -> None:
    mid = start + timedelta(days=d1_off)
    end = mid + timedelta(days=d2_off)
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        f_tot = day_count_fraction_decimal(start, end, conv)
        f_1 = day_count_fraction_decimal(start, mid, conv)
        f_2 = day_count_fraction_decimal(mid, end, conv)
        assert f_tot >= Decimal(0)
        assert abs(f_tot - (f_1 + f_2)) < Decimal("1e-45")
