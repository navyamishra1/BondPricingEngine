"""Elasticity Lab API route wrapping independent elasticity_engine."""

from __future__ import annotations

import csv
from decimal import Decimal
import io
import json
import time
from typing import Any

from fastapi import APIRouter, Request

from elasticity_engine import (
    PriceQuantityPoint,
    compute_arc_elasticity,
    fit_log_log_ols,
)
from ui.api.errors import ApiAdapterError, map_backend_exception
from ui.api.schemas import ElasticityRequest, _validate_api_decimal_str
from ui.api.serializer import (
    CanonicalJSONResponse,
    format_compact_decimal,
    format_decimal_fixed,
    get_engine_git_sha,
)

router = APIRouter(prefix="/api/v1", tags=["elasticity"])
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MiB


@router.post("/elasticity", response_class=CanonicalJSONResponse)
async def analyze_elasticity(request: Request) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    ctype = request.headers.get("content-type", "")
    points: list[PriceQuantityPoint] = []
    warnings: list[str] = [
        "Observational data; elasticity is not a causal estimate.",
        "Fitted regression line and pointwise confidence band are not provided by the backend.",
    ]

    if "multipart/form-data" in ctype:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise ApiAdapterError(
                422,
                "VALIDATION_ERROR",
                "CSV file is required in multipart upload.",
                [{"path": "file", "message": "Attach a CSV file."}],
            )
        raw_bytes = await upload.read()
        if len(raw_bytes) > MAX_UPLOAD_BYTES:
            raise ApiAdapterError(
                413,
                "UPLOAD_TOO_LARGE",
                f"Upload exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MiB limit.",
            )
        price_col = str(form.get("price_column", "price"))
        qty_col = str(form.get("quantity_column", "quantity"))

        text = raw_bytes.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames or price_col not in reader.fieldnames or qty_col not in reader.fieldnames:
            raise ApiAdapterError(
                422,
                "VALIDATION_ERROR",
                f"CSV must contain mapped columns '{price_col}' and '{qty_col}'.",
                [{"path": "columns", "message": f"Available columns: {reader.fieldnames}"}],
            )
        for row_num, row in enumerate(reader, start=2):
            try:
                p_dec = _validate_api_decimal_str(row[price_col])
                q_dec = _validate_api_decimal_str(row[qty_col])
                points.append(PriceQuantityPoint(price=p_dec, quantity=q_dec))
            except Exception as exc:
                raise ApiAdapterError(
                    422,
                    "ELASTICITY_ROW_VALIDATION_ERROR",
                    f"Invalid observation at CSV row {row_num}: {exc}",
                    [{"path": f"row_{row_num}", "message": str(exc)}],
                ) from exc
    else:
        body = await request.body()
        if len(body) > MAX_UPLOAD_BYTES:
            raise ApiAdapterError(413, "UPLOAD_TOO_LARGE", "Request body exceeds 10 MiB limit.")
        try:
            payload = json.loads(body)
        except json.JSONDecodeError as exc:
            raise ApiAdapterError(422, "VALIDATION_ERROR", f"Invalid JSON: {exc}") from exc
        req = ElasticityRequest.model_validate(payload)
        try:
            for idx, obs in enumerate(req.observations, start=1):
                points.append(PriceQuantityPoint(price=obs.price, quantity=obs.quantity))
        except Exception as exc:
            raise ApiAdapterError(
                422,
                "ELASTICITY_ROW_VALIDATION_ERROR",
                f"Invalid observation at row {idx}: {exc}",
                [{"path": f"observations.{idx - 1}", "message": str(exc)}],
            ) from exc

    if len(points) < 2:
        raise ApiAdapterError(
            422,
            "ELASTICITY_VALIDATION_ERROR",
            "At least 2 observations are required for arc elasticity (3+ for OLS).",
            [{"path": "observations", "message": "Provide at least 2 observations."}],
        )

    # Sort ascending by price for deterministic pairwise arc intervals without altering original values
    ordered = sorted(points, key=lambda pt: pt.price)
    arc_estimates: list[dict[str, str]] = []
    for i in range(len(ordered) - 1):
        if ordered[i].price == ordered[i + 1].price:
            continue
        try:
            arc = compute_arc_elasticity(ordered[i], ordered[i + 1])
            arc_estimates.append(
                {
                    "price_1": format_decimal_fixed(arc.point_1.price),
                    "quantity_1": format_decimal_fixed(arc.point_1.quantity),
                    "price_2": format_decimal_fixed(arc.point_2.price),
                    "quantity_2": format_decimal_fixed(arc.point_2.quantity),
                    "arc_elasticity": format_decimal_fixed(arc.arc_elasticity),
                    "display_arc_elasticity": format_compact_decimal(
                        arc.arc_elasticity, max_dp=4, min_dp=2
                    ),
                }
            )
        except Exception as exc:
            raise map_backend_exception(exc, default_field="observations") from exc

    ols_payload: dict[str, Any] | None = None
    positive_anomalous = False
    if len(points) >= 3:
        try:
            ols = fit_log_log_ols(points)
            positive_anomalous = ols.elasticity > Decimal(0)
            ols_payload = {
                "elasticity": format_decimal_fixed(ols.elasticity),
                "intercept": format_decimal_fixed(ols.intercept),
                "standard_error": format_decimal_fixed(ols.standard_error),
                "r_squared": format_decimal_fixed(ols.r_squared),
                "sample_size": ols.sample_size,
                "degrees_of_freedom": ols.degrees_of_freedom,
                "t_critical_95": format_decimal_fixed(ols.t_critical_95),
                "ci_lower": format_decimal_fixed(ols.ci_lower),
                "ci_upper": format_decimal_fixed(ols.ci_upper),
                "display": {
                    "elasticity": format_compact_decimal(ols.elasticity, max_dp=4, min_dp=2),
                    "standard_error": format_compact_decimal(ols.standard_error, max_dp=4, min_dp=2),
                    "r_squared": format_compact_decimal(ols.r_squared, max_dp=4, min_dp=2),
                    "ci_lower": format_compact_decimal(ols.ci_lower, max_dp=4, min_dp=2),
                    "ci_upper": format_compact_decimal(ols.ci_upper, max_dp=4, min_dp=2),
                },
                "classification": ols.classification.value,
            }
        except Exception as exc:
            raise map_backend_exception(exc, default_field="observations") from exc
    else:
        warnings.append("Only 2 observations supplied: log-log OLS regression and classification require at least 3.")

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "sample_size": len(points),
        "fitted_line_supported": False,
        "positive_elasticity_anomalous": positive_anomalous,
        "observations": [
            {
                "price": format_decimal_fixed(pt.price),
                "quantity": format_decimal_fixed(pt.quantity),
            }
            for pt in points
        ],
        "arc_estimates": arc_estimates,
        "ols": ols_payload,
        "warnings": warnings,
    }
