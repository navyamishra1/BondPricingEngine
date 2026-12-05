"""Deterministic weekend-only and caller-supplied holiday calendars."""

from __future__ import annotations

import calendar as pycal
from datetime import date, timedelta
from typing import Any

from pydantic import BaseModel, ConfigDict

from bond_engine.types import (
    BusinessDayConvention,
    CalendarValidationError,
    StrictDate,
    UnsupportedConventionError,
)


class HolidayCalendar(BaseModel):
    """Weekend-only or caller-supplied holiday calendar with verified provenance."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    name: str
    provenance: str
    holidays: tuple[StrictDate, ...] = ()
    weekend_weekdays: frozenset[int] = frozenset({5, 6})

    def __init__(self, **data: Any) -> None:
        super().__init__(**data)
        if not self.name or not self.name.strip():
            raise CalendarValidationError("Calendar name must be non-empty.")
        if not self.provenance or not self.provenance.strip():
            raise CalendarValidationError(
                f"Calendar '{self.name}' requires explicit non-empty holiday provenance."
            )
        for i in range(len(self.holidays) - 1):
            if self.holidays[i] == self.holidays[i + 1]:
                raise CalendarValidationError(
                    f"Duplicate holiday date {self.holidays[i]} in calendar '{self.name}'."
                )
            if self.holidays[i] > self.holidays[i + 1]:
                raise CalendarValidationError(
                    f"Holidays in calendar '{self.name}' must be strictly sorted ascending."
                )

    def is_holiday(self, d: date) -> bool:
        return d in self.holidays

    def is_business_day(self, d: date) -> bool:
        return d.weekday() not in self.weekend_weekdays and not self.is_holiday(d)

    def adjust(self, d: date, convention: BusinessDayConvention) -> date:
        if convention == BusinessDayConvention.UNADJUSTED:
            return d

        if convention == BusinessDayConvention.FOLLOWING:
            cur = d
            while not self.is_business_day(cur):
                cur += timedelta(days=1)
            return cur

        if convention == BusinessDayConvention.MODIFIED_FOLLOWING:
            cur = d
            while not self.is_business_day(cur):
                cur += timedelta(days=1)
            if cur.month != d.month:
                cur = d
                while not self.is_business_day(cur):
                    cur -= timedelta(days=1)
            return cur

        if convention == BusinessDayConvention.PRECEDING:
            cur = d
            while not self.is_business_day(cur):
                cur -= timedelta(days=1)
            return cur

        raise UnsupportedConventionError(f"Unsupported BusinessDayConvention: {convention!r}")


WEEKEND_CALENDAR = HolidayCalendar(
    name="WEEKEND",
    provenance="ISO-8601 standard Saturday/Sunday weekend-only calendar (no national holidays assumed).",
    holidays=(),
)


def get_calendar(name: str, custom_calendar: HolidayCalendar | None = None) -> HolidayCalendar:
    """Return WEEKEND calendar or validate caller-supplied calendar; reject invented holiday tables."""
    if custom_calendar is not None:
        if custom_calendar.name.upper() != name.upper():
            raise CalendarValidationError(
                f"Requested calendar '{name}' does not match provided calendar '{custom_calendar.name}'."
            )
        return custom_calendar
    if name.upper() == "WEEKEND":
        return WEEKEND_CALENDAR
    raise CalendarValidationError(
        f"Calendar '{name}' has no built-in holiday data. "
        "Supply an explicit HolidayCalendar with provenance, or use 'WEEKEND'."
    )


def is_end_of_month(d: date) -> bool:
    _, last_day = pycal.monthrange(d.year, d.month)
    return d.day == last_day


def add_months(d: date, months: int, preserve_eom: bool = True) -> date:
    """Shift a date by `months` preserving end-of-month when enabled."""
    was_eom = preserve_eom and is_end_of_month(d)
    total_months = d.year * 12 + (d.month - 1) + months
    year, month0 = divmod(total_months, 12)
    month = month0 + 1
    _, max_day = pycal.monthrange(year, month)
    day = max_day if was_eom else min(d.day, max_day)
    return date(year, month, day)
