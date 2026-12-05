"""Strict Pydantic v2 Decimal-only models for the independent elasticity engine."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict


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


StrictDecimal = Annotated[Decimal, BeforeValidator(_validate_strict_decimal)]


class ElasticityValidationError(ValueError):
    """Raised when price-quantity inputs fail elasticity statistical or domain checks."""


class ElasticityClassification(str, Enum):
    ELASTIC = "ELASTIC"
    INELASTIC = "INELASTIC"
    INCONCLUSIVE = "INCONCLUSIVE"


class PriceQuantityPoint(BaseModel):
    """Strictly positive observed (price, quantity) pair."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    price: StrictDecimal
    quantity: StrictDecimal

    def __init__(self, **data: Any) -> None:
        super().__init__(**data)
        if self.price <= Decimal(0):
            raise ElasticityValidationError(f"price must be strictly positive, got {self.price}.")
        if self.quantity <= Decimal(0):
            raise ElasticityValidationError(f"quantity must be strictly positive, got {self.quantity}.")


class ArcElasticityResult(BaseModel):
    """Midpoint arc price elasticity result (intentionally unclassified per spec)."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    point_1: PriceQuantityPoint
    point_2: PriceQuantityPoint
    arc_elasticity: StrictDecimal


class LogLogOLSResult(BaseModel):
    """Constant-elasticity log-log OLS result ln(Q) = a + e * ln(P) with 95% CI."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    elasticity: StrictDecimal
    intercept: StrictDecimal
    standard_error: StrictDecimal
    r_squared: StrictDecimal
    sample_size: int
    degrees_of_freedom: int
    t_critical_95: StrictDecimal
    ci_lower: StrictDecimal
    ci_upper: StrictDecimal
    classification: ElasticityClassification
