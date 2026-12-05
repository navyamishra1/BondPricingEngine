"""Structured error mapping from backend bond_engine/elasticity_engine exceptions."""

from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from bond_engine.types import (
    CalendarValidationError,
    PricingConvergenceError,
    TermSheetValidationError,
    UnsupportedConventionError,
)
from elasticity_engine.models import ElasticityValidationError


class ApiAdapterError(Exception):
    """Structured API error carrying HTTP status, machine code, and field errors."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields or []


def format_error_payload(
    code: str,
    message: str,
    fields: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    return {
        "code": code,
        "fields": fields or [],
        "message": message,
    }


def map_backend_exception(exc: Exception, default_field: str = "input") -> ApiAdapterError:
    """Map actual backend exception types to deterministic structured API error codes."""
    if isinstance(exc, ApiAdapterError):
        return exc
    if isinstance(exc, UnsupportedConventionError):
        return ApiAdapterError(422, "UNSUPPORTED_CONVENTION", str(exc), [{"path": default_field, "message": str(exc)}])
    if isinstance(exc, CalendarValidationError):
        return ApiAdapterError(422, "CALENDAR_VALIDATION_ERROR", str(exc), [{"path": "calendar", "message": str(exc)}])
    if isinstance(exc, PricingConvergenceError):
        msg = str(exc)
        code = "PRICE_OUT_OF_BOUNDS" if "dirty price" in msg.lower() else "CONVERGENCE_ERROR"
        return ApiAdapterError(422, code, msg, [{"path": "quote_value", "message": msg}])
    if isinstance(exc, TermSheetValidationError):
        return ApiAdapterError(422, "TERM_SHEET_VALIDATION_ERROR", str(exc), [{"path": default_field, "message": str(exc)}])
    if isinstance(exc, ElasticityValidationError):
        return ApiAdapterError(422, "ELASTICITY_VALIDATION_ERROR", str(exc), [{"path": "observations", "message": str(exc)}])
    if isinstance(exc, ValidationError):
        fields: list[dict[str, str]] = []
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", ())) or default_field
            fields.append({"path": loc, "message": str(err.get("msg", "Invalid value"))})
        return ApiAdapterError(422, "VALIDATION_ERROR", "Input validation failed.", fields)
    if isinstance(exc, TypeError):
        msg = str(exc)
        code = "FLOAT_INPUT_FORBIDDEN" if "float" in msg.lower() else "TYPE_ERROR"
        return ApiAdapterError(422, code, msg, [{"path": default_field, "message": msg}])
    if isinstance(exc, ValueError):
        return ApiAdapterError(422, "VALIDATION_ERROR", str(exc), [{"path": default_field, "message": str(exc)}])
    return ApiAdapterError(500, "INTERNAL_ENGINE_ERROR", str(exc), [])


async def api_adapter_error_handler(_request: Request, exc: ApiAdapterError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content=format_error_payload(exc.code, exc.message, exc.fields),
    )


async def request_validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    fields: list[dict[str, str]] = []
    has_float_err = False
    for err in exc.errors():
        loc_parts = [str(p) for p in err.get("loc", ()) if p != "body"]
        path = ".".join(loc_parts) or "body"
        msg = str(err.get("msg", "Validation error"))
        if "float" in msg.lower():
            has_float_err = True
        fields.append({"path": path, "message": msg})
    code = "FLOAT_INPUT_FORBIDDEN" if has_float_err else "VALIDATION_ERROR"
    message = (
        "Binary JSON floating-point numbers are forbidden for financial fields; pass Decimal strings."
        if has_float_err
        else "Request validation failed."
    )
    return JSONResponse(
        status_code=422,
        content=format_error_payload(code, message, fields),
    )
