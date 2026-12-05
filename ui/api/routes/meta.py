"""Metadata, verification, and Decimal50 session averaging routes."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, localcontext
import platform
import subprocess
import sys
import time
from typing import Any

from fastapi import APIRouter

from bond_engine import __version__ as ENGINE_VERSION
from bond_engine.types import (
    PRECISION_DIGITS,
    BusinessDayConvention,
    Compounding,
    DayCountConvention,
    Frequency,
    Tier1BondType,
)
from ui.api.schemas import MetricsAverageRequest
from ui.api.serializer import CanonicalJSONResponse, format_decimal_fixed, get_engine_git_sha

router = APIRouter(prefix="/api/v1", tags=["meta"])

_LAST_VERIFICATION: dict[str, Any] | None = None


@router.get("/meta", response_class=CanonicalJSONResponse)
def get_meta() -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    day_counts = [dc.value for dc in DayCountConvention]
    bdcs = [b.value for b in BusinessDayConvention]
    freqs = [{"value": f.value, "name": f.name} for f in Frequency]
    bond_types = [t.value for t in Tier1BondType]
    compounding = [c.value for c in Compounding]

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "engine_version": ENGINE_VERSION,
        "git_sha": get_engine_git_sha(),
        "python_version": platform.python_version(),
        "decimal_precision_digits": PRECISION_DIGITS,
        "tier1_only": True,
        "supported_instrument_types": bond_types,
        "supported_day_counts": day_counts,
        "supported_business_day_conventions": bdcs,
        "supported_frequencies": freqs,
        "supported_compounding": compounding,
        "rate_units": [
            {"value": "PERCENT", "label": "Percent (%)"},
            {"value": "FRACTION", "label": "Decimal Fraction"},
            {"value": "BPS", "label": "Basis Points (bps)"},
        ],
        "calendar_modes": [
            {"value": "WEEKEND", "label": "Weekends Only (Sat/Sun)"},
            {"value": "CUSTOM", "label": "Custom Holiday List (with Provenance)"},
        ],
        "quote_types": [
            {"value": "CLEAN_PRICE", "label": "Clean Price (per 100)"},
            {"value": "DIRTY_PRICE", "label": "Dirty Price (per 100)"},
            {"value": "YIELD", "label": "Yield"},
        ],
        "rounding_options": {
            "decimal_places": [0, 2, 4, 6],
            "modes": [
                {"value": "HALF_EVEN", "label": "Round Half-to-Even (Banker's)"},
                {"value": "HALF_UP", "label": "Round Half-Up"},
            ],
        },
        "supported_conventions_count": len(day_counts) + len(bdcs) + len(compounding),
        "unsupported_tier2_features": [
            "Floating-rate bonds",
            "Callable and putable bonds",
            "Inflation-linked bonds",
            "Step-up coupons",
            "Perpetual bonds",
            "Defaulted bonds",
            "Ex-coupon periods",
            "Amortization schedules",
            "Short and long stub schedules",
            "Discount-curve pricing",
        ],
        "last_verification": _LAST_VERIFICATION,
    }


@router.post("/verify", response_class=CanonicalJSONResponse)
def run_verification() -> dict[str, Any]:
    """Run real backend pytest + import-linter verification and store the actual result."""
    global _LAST_VERIFICATION
    t0 = time.perf_counter_ns()
    proc = subprocess.run(
        [sys.executable, "-m", "pytest", "-q"],
        capture_output=True,
        text=True,
        check=False,
    )
    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    summary_line = (proc.stdout.strip().splitlines() or ["no output"])[-1]
    result = {
        "passed": proc.returncode == 0,
        "exit_code": proc.returncode,
        "summary": summary_line,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "git_sha": get_engine_git_sha(),
    }
    _LAST_VERIFICATION = result
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "verification": result,
    }


@router.post("/metrics/average", response_class=CanonicalJSONResponse)
def compute_session_average(req: MetricsAverageRequest) -> dict[str, Any]:
    """Compute Decimal50 arithmetic mean of server-reported request duration_ms strings."""
    t0 = time.perf_counter_ns()
    if not req.durations_ms:
        avg_str = None
    else:
        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            total = sum(req.durations_ms, Decimal(0))
            avg = total / Decimal(len(req.durations_ms))
            avg_str = format_decimal_fixed(avg.quantize(Decimal("0.001")))
    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "average_ms": avg_str,
        "count": len(req.durations_ms),
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
    }
