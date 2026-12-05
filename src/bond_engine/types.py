"""Strict Pydantic v2 Tier 1 domain models, Decimal-only types, and explicit Tier 2 rejections."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict

PRECISION_DIGITS = 50


class UnsupportedConventionError(ValueError):
    """Raised when an out-of-scope Tier 2 feature or unsupported convention is requested."""


class TermSheetValidationError(ValueError):
    """Raised when a Tier 1 bond term sheet fails structural or mathematical validation."""


class CalendarValidationError(ValueError):
    """Raised when a holiday calendar has missing provenance, duplicates, or unsorted dates."""


class PricingConvergenceError(RuntimeError):
    """Raised when the Decimal yield solver cannot converge within tolerance."""


def _validate_strict_decimal(value: Any) -> Decimal:
    if isinstance(value, bool):
        raise TypeError("Boolean cannot be coerced to StrictDecimal.")
    if isinstance(value, float):
        raise TypeError("Binary float is forbidden; provide Decimal, int, or decimal str.")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError(f"Decimal must be finite, got {value}.")
        return value
    if isinstance(value, (int, str)):
        try:
            dec = Decimal(value)
        except InvalidOperation as exc:
            raise ValueError(f"Invalid decimal representation: {value!r}") from exc
        if not dec.is_finite():
            raise ValueError(f"Decimal must be finite, got {dec}.")
        return dec
    raise TypeError(f"Expected Decimal, int, or str; got {type(value).__name__}.")


def _validate_strict_date(value: Any) -> date:
    if isinstance(value, datetime) or not isinstance(value, date):
        raise TypeError(f"Expected datetime.date (not datetime), got {type(value).__name__}.")
    return value


StrictDecimal = Annotated[Decimal, BeforeValidator(_validate_strict_decimal)]
StrictDate = Annotated[date, BeforeValidator(_validate_strict_date)]


class DayCountConvention(str, Enum):
    THIRTY_360_US = "30/360_US"
    THIRTY_360_BOND_BASIS = "30/360_BOND_BASIS"
    THIRTY_E_360 = "30E/360"
    THIRTY_E_360_ISDA = "30E/360_ISDA"
    ACT_360 = "ACT/360"
    ACT_365F = "ACT/365F"
    ACT_ACT_ISDA = "ACT/ACT_ISDA"
    ACT_ACT_ICMA = "ACT/ACT_ICMA"


class BusinessDayConvention(str, Enum):
    UNADJUSTED = "UNADJUSTED"
    FOLLOWING = "FOLLOWING"
    MODIFIED_FOLLOWING = "MODIFIED_FOLLOWING"
    PRECEDING = "PRECEDING"


class Frequency(int, Enum):
    ZERO = 0
    ANNUAL = 1
    SEMI_ANNUAL = 2
    QUARTERLY = 4
    MONTHLY = 12

    @property
    def months_per_period(self) -> int:
        if self == Frequency.ZERO:
            return 0
        return 12 // int(self.value)


class Compounding(str, Enum):
    PERIODIC = "PERIODIC"
    CONTINUOUS = "CONTINUOUS"
    SIMPLE = "SIMPLE"


class Tier1BondType(str, Enum):
    FIXED_BULLET = "FIXED_BULLET"
    ZERO_COUPON = "ZERO_COUPON"


class PricePer100(BaseModel):
    """Bond price or accrual quoted per 100 units of face value."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)
    amount: StrictDecimal


class CashAmount(BaseModel):
    """Currency-denominated monetary amount scaled by face value."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)
    amount: StrictDecimal
    currency: str = "INR"

    def __init__(self, **data: Any) -> None:
        super().__init__(**data)
        if not self.currency or len(self.currency.strip()) != 3:
            raise TermSheetValidationError(f"Currency must be a 3-letter ISO code, got {self.currency!r}.")


class BondSpec(BaseModel):
    """Immutable Tier 1 bond specification (fixed-rate bullet and zero-coupon only)."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    isin: str
    issue_date: StrictDate
    maturity_date: StrictDate
    coupon_rate: StrictDecimal
    frequency: Frequency = Frequency.SEMI_ANNUAL
    day_count: DayCountConvention = DayCountConvention.ACT_ACT_ICMA
    business_day_convention: BusinessDayConvention | str = BusinessDayConvention.MODIFIED_FOLLOWING
    calendar_name: str = "WEEKEND"
    face_value: StrictDecimal = Decimal("100")
    currency: str = "INR"
    dated_date: StrictDate | None = None
    end_of_month: bool = True
    bond_type: Tier1BondType | str = Tier1BondType.FIXED_BULLET

    # Explicit Tier 2 quarantine guards: rejected immediately with UnsupportedConventionError
    floating_spread: StrictDecimal | None = None
    floating_index: str | None = None
    floating_cap: StrictDecimal | None = None
    floating_floor: StrictDecimal | None = None
    is_callable: bool = False
    is_puttable: bool = False
    call_schedule: tuple[Any, ...] = ()
    put_schedule: tuple[Any, ...] = ()
    is_inflation_linked: bool = False
    inflation_index: str | None = None
    coupon_steps: tuple[Any, ...] = ()
    is_perpetual: bool = False
    is_defaulted: bool = False
    ex_coupon_days: int = 0
    ex_dividend_days: int = 0
    amortization_schedule: tuple[Any, ...] = ()
    stub_rule: str | None = None
    first_coupon_date: StrictDate | None = None
    penultimate_coupon_date: StrictDate | None = None
    discount_curve: Any | None = None

    def __init__(self, **data: Any) -> None:
        super().__init__(**data)
        # 1. Enforce Tier 2 exclusions explicitly
        if isinstance(self.bond_type, str) and not isinstance(self.bond_type, Tier1BondType):
            if self.bond_type in ("FIXED_BULLET", "ZERO_COUPON"):
                object.__setattr__(self, "bond_type", Tier1BondType(self.bond_type))
            else:
                raise UnsupportedConventionError(
                    f"Bond type {self.bond_type!r} is outside Tier 1 scope "
                    "(fixed-rate bullet and zero-coupon only)."
                )

        if isinstance(self.business_day_convention, str) and not isinstance(
            self.business_day_convention, BusinessDayConvention
        ):
            try:
                bdc = BusinessDayConvention(self.business_day_convention)
                object.__setattr__(self, "business_day_convention", bdc)
            except ValueError as exc:
                raise UnsupportedConventionError(
                    f"Unsupported business day convention: {self.business_day_convention!r}."
                ) from exc

        if (
            self.floating_spread is not None
            or self.floating_index is not None
            or self.floating_cap is not None
            or self.floating_floor is not None
        ):
            raise UnsupportedConventionError("Floating-rate bonds are excluded from Tier 1 scope.")
        if self.is_callable or self.is_puttable or self.call_schedule or self.put_schedule:
            raise UnsupportedConventionError("Callable and putable bonds are excluded from Tier 1 scope.")
        if self.is_inflation_linked or self.inflation_index is not None:
            raise UnsupportedConventionError("Inflation-linked bonds are excluded from Tier 1 scope.")
        if self.coupon_steps:
            raise UnsupportedConventionError("Step-up/step-down coupons are excluded from Tier 1 scope.")
        if self.is_perpetual:
            raise UnsupportedConventionError("Perpetual bonds are excluded from Tier 1 scope.")
        if self.is_defaulted:
            raise UnsupportedConventionError("Defaulted bonds are excluded from Tier 1 scope.")
        if self.ex_coupon_days != 0 or self.ex_dividend_days != 0:
            raise UnsupportedConventionError("Ex-coupon periods are excluded from Tier 1 scope.")
        if self.amortization_schedule:
            raise UnsupportedConventionError("Amortization schedules are excluded from Tier 1 scope.")
        if (
            self.stub_rule is not None
            or self.first_coupon_date is not None
            or self.penultimate_coupon_date is not None
        ):
            raise UnsupportedConventionError("Short and long stub schedules are excluded from Tier 1 scope.")
        if self.discount_curve is not None:
            raise UnsupportedConventionError("Discount-curve pricing is excluded from Tier 1 scope.")

        # 2. Structural & financial invariants
        if not self.isin or not self.isin.strip():
            raise TermSheetValidationError("ISIN/identifier must be non-empty.")
        if not self.currency or len(self.currency.strip()) != 3:
            raise TermSheetValidationError(f"Currency must be a 3-letter ISO code, got {self.currency!r}.")

        eff_dated = self.dated_date if self.dated_date is not None else self.issue_date
        object.__setattr__(self, "dated_date", eff_dated)

        if self.issue_date > self.maturity_date:
            raise TermSheetValidationError(
                f"issue_date ({self.issue_date}) cannot follow maturity_date ({self.maturity_date})."
            )
        if eff_dated >= self.maturity_date:
            raise TermSheetValidationError(
                f"dated_date ({eff_dated}) must precede maturity_date ({self.maturity_date})."
            )
        if self.face_value <= Decimal("0"):
            raise TermSheetValidationError(f"face_value must be positive, got {self.face_value}.")
        if self.coupon_rate < Decimal("0"):
            raise TermSheetValidationError(f"coupon_rate cannot be negative, got {self.coupon_rate}.")

        if self.frequency == Frequency.ZERO or self.bond_type == Tier1BondType.ZERO_COUPON:
            if self.frequency != Frequency.ZERO or self.coupon_rate != Decimal("0"):
                raise TermSheetValidationError(
                    "Zero-coupon bonds require frequency == Frequency.ZERO and coupon_rate == 0."
                )
            object.__setattr__(self, "bond_type", Tier1BondType.ZERO_COUPON)


class CashFlow(BaseModel):
    """Single Tier 1 regular or zero-coupon cash-flow period."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    period_index: int
    accrual_start: StrictDate
    accrual_end: StrictDate
    payment_date: StrictDate
    ref_start: StrictDate
    ref_end: StrictDate
    coupon_rate: StrictDecimal
    notional: CashAmount
    day_count_fraction: StrictDecimal
    coupon_cash: CashAmount
    principal_cash: CashAmount
    total_cash: CashAmount
