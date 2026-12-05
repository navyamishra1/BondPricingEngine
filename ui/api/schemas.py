"""Strict Pydantic v2 schemas for the BondIQ localhost FastAPI adapter."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict


def _validate_api_decimal_str(value: Any) -> Decimal:
    if isinstance(value, bool):
        raise ValueError("Boolean is forbidden; pass a Decimal string.")
    if isinstance(value, float):
        raise ValueError("JSON floating-point numbers are forbidden for financial fields; pass a Decimal string.")
    if isinstance(value, int):
        raise ValueError("Financial fields must be passed as Decimal strings, not JSON integers.")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError(f"Decimal must be finite, got {value}.")
        return value
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise ValueError("Financial Decimal string cannot be empty.")
        try:
            dec = Decimal(stripped)
        except InvalidOperation as exc:
            raise ValueError(f"Invalid Decimal string: {value!r}") from exc
        if not dec.is_finite():
            raise ValueError(f"Decimal must be finite, got {value!r}.")
        return dec
    raise ValueError(f"Expected Decimal string; got {type(value).__name__}.")


def _validate_api_date(value: Any) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value.strip())
        except ValueError as exc:
            raise ValueError(f"Invalid ISO date string: {value!r}") from exc
    raise ValueError(f"Expected ISO date string (YYYY-MM-DD), got {type(value).__name__}.")


ApiDecimal = Annotated[Decimal, BeforeValidator(_validate_api_decimal_str)]
ApiDate = Annotated[date, BeforeValidator(_validate_api_date)]


class CustomCalendarInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    name: str
    provenance: str
    holidays: list[ApiDate] = []


class TermSheetInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    isin: str
    bond_type: str = "FIXED_BULLET"
    currency: str = "INR"
    face_value: ApiDecimal
    coupon_rate: ApiDecimal
    coupon_rate_unit: Literal["FRACTION", "PERCENT", "BPS"] = "PERCENT"
    frequency: int = 2
    day_count: str = "ACT/ACT_ICMA"
    issue_date: ApiDate
    maturity_date: ApiDate
    dated_date: ApiDate | None = None
    end_of_month: bool = True

    # Tier 2 pass-through guards so backend raises UnsupportedConventionError
    floating_spread: ApiDecimal | None = None
    floating_index: str | None = None
    is_callable: bool = False
    is_puttable: bool = False
    is_inflation_linked: bool = False
    is_perpetual: bool = False
    is_defaulted: bool = False
    ex_coupon_days: int = 0
    amortization_schedule: list[Any] = []
    stub_rule: str | None = None
    discount_curve: Any | None = None


class SettlementInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    mode: Literal["EXPLICIT", "T_PLUS"] = "EXPLICIT"
    settlement_date: ApiDate | None = None
    trade_date: ApiDate | None = None
    t_plus: int | None = None
    business_day_convention: str = "MODIFIED_FOLLOWING"
    calendar_mode: Literal["WEEKEND", "CUSTOM"] = "WEEKEND"
    custom_calendar: CustomCalendarInput | None = None


class QuoteInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    quote_type: Literal["CLEAN_PRICE", "DIRTY_PRICE", "YIELD"]
    value: ApiDecimal
    yield_unit: Literal["FRACTION", "PERCENT", "BPS"] = "PERCENT"
    compounding: Literal["PERIODIC", "CONTINUOUS", "SIMPLE"] = "PERIODIC"
    compounding_freq: int | None = None


class CashModeInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    enabled: bool = False
    trade_nominal: ApiDecimal | None = None
    rounding_dp: int | None = None
    rounding_mode: Literal["HALF_EVEN", "HALF_UP"] | None = None


class PriceRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    term_sheet: TermSheetInput
    settlement: SettlementInput
    quote: QuoteInput
    cash_mode: CashModeInput = CashModeInput()


class RiskRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    term_sheet: TermSheetInput
    settlement: SettlementInput
    quote: QuoteInput


class ScenarioRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    term_sheet: TermSheetInput
    settlement: SettlementInput
    base_yield: ApiDecimal
    yield_unit: Literal["FRACTION", "PERCENT", "BPS"] = "PERCENT"
    compounding: Literal["PERIODIC", "CONTINUOUS", "SIMPLE"] = "PERIODIC"
    compounding_freq: int | None = None
    yields: list[ApiDecimal] | None = None
    start_yield: ApiDecimal | None = None
    end_yield: ApiDecimal | None = None
    num_points: int = 41


class CashFlowsRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    term_sheet: TermSheetInput
    settlement: SettlementInput


class ElasticityPointInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    price: ApiDecimal
    quantity: ApiDecimal


class ElasticityRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    observations: list[ElasticityPointInput]


class BatchRowInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    row_index: int | None = None
    term_sheet: TermSheetInput
    settlement: SettlementInput
    quote: QuoteInput


class BatchJsonRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    workers: Literal[1, 2, 4] = 1
    rows: list[BatchRowInput]


class MetricsAverageRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    durations_ms: list[ApiDecimal]
