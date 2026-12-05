"""Batch portfolio validation, deterministic Decimal50 pricing, server-side query, and export."""

from __future__ import annotations

from collections import OrderedDict
import csv
from datetime import date
from decimal import Decimal
import io
import json
import time
from typing import Any
import uuid

from fastapi import APIRouter, Query, Request, Response

from bond_engine.batch import price_batch_decimal
from bond_engine.pricer import ExactDecimalPricer
from bond_engine.schedule import generate_schedule
from bond_engine.types import BondSpec, Compounding, PricePer100
from ui.api.errors import ApiAdapterError, map_backend_exception
from ui.api.routes.pricing import _resolve_spec_and_settlement
from ui.api.schemas import (
    BatchJsonRequest,
    BatchRowInput,
    QuoteInput,
    SettlementInput,
    TermSheetInput,
)
from ui.api.serializer import (
    CanonicalJSONResponse,
    format_decimal_fixed,
    fraction_to_percent,
    get_engine_git_sha,
    scale_rate_to_fraction,
)

router = APIRouter(prefix="/api/v1", tags=["batch"])
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
_MAX_JOBS = 16
_JOBS: OrderedDict[str, dict[str, Any]] = OrderedDict()
_PRICER = ExactDecimalPricer()


def _parse_csv_batch_rows(text: str) -> list[dict[str, Any]]:
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ApiAdapterError(422, "VALIDATION_ERROR", "CSV file is empty or missing header row.")
    rows: list[dict[str, Any]] = []
    for idx, raw in enumerate(reader, start=1):
        rows.append({"row_index": idx, "raw": raw})
    return rows


def _validate_single_raw_row(
    row_index: int,
    raw_dict: dict[str, Any],
) -> tuple[BondSpec, date, QuoteInput] | dict[str, Any]:
    """Validate one CSV dict row via strict Pydantic + backend BondSpec/schedule."""
    isin_guess = str(raw_dict.get("isin", f"ROW_{row_index}"))
    try:
        freq_val = int(str(raw_dict.get("frequency", "2")).strip())
        eom_raw = str(raw_dict.get("end_of_month", "true")).strip().lower()
        eom = eom_raw in ("true", "1", "yes")
        ts = TermSheetInput(
            isin=str(raw_dict["isin"]).strip(),
            bond_type=str(raw_dict.get("bond_type", "FIXED_BULLET")).strip(),
            currency=str(raw_dict.get("currency", "INR")).strip(),
            face_value=str(raw_dict.get("face_value", "100")).strip(),
            coupon_rate=str(raw_dict.get("coupon_rate", "")).strip(),
            coupon_rate_unit=str(raw_dict.get("coupon_rate_unit", "PERCENT")).strip(),  # type: ignore[arg-type]
            frequency=freq_val,
            day_count=str(raw_dict.get("day_count", "ACT/ACT_ICMA")).strip(),
            issue_date=str(raw_dict.get("issue_date", "")).strip(),
            maturity_date=str(raw_dict.get("maturity_date", "")).strip(),
            end_of_month=eom,
            stub_rule=raw_dict.get("stub_rule") or None,
        )
        stl = SettlementInput(
            mode="EXPLICIT",
            settlement_date=str(raw_dict.get("settlement_date", "")).strip(),
            business_day_convention=str(raw_dict.get("business_day_convention", "MODIFIED_FOLLOWING")).strip(),
            calendar_mode="WEEKEND",
        )
        qt = QuoteInput(
            quote_type=str(raw_dict.get("quote_type", "YIELD")).strip(),  # type: ignore[arg-type]
            value=str(raw_dict.get("quote_value", "")).strip(),
            yield_unit=str(raw_dict.get("yield_unit", "PERCENT")).strip(),  # type: ignore[arg-type]
            compounding=str(raw_dict.get("compounding", "PERIODIC")).strip(),  # type: ignore[arg-type]
        )
        spec, settle_date, _ = _resolve_spec_and_settlement(ts, stl)
        _ = generate_schedule(spec)
        if settle_date >= spec.maturity_date:
            raise ValueError(f"settlement_date ({settle_date}) must precede maturity_date ({spec.maturity_date}).")
        return spec, settle_date, qt
    except Exception as exc:
        mapped = map_backend_exception(exc, default_field="row")
        return {
            "row_index": row_index,
            "isin": isin_guess,
            "status": "ERROR",
            "code": mapped.code,
            "message": mapped.message,
            "fields": mapped.fields,
        }


def _validate_structured_row(row_index: int, row: BatchRowInput) -> tuple[BondSpec, date, QuoteInput] | dict[str, Any]:
    try:
        spec, settle_date, _ = _resolve_spec_and_settlement(row.term_sheet, row.settlement)
        if settle_date >= spec.maturity_date:
            raise ValueError(f"settlement_date ({settle_date}) must precede maturity_date ({spec.maturity_date}).")
        return spec, settle_date, row.quote
    except Exception as exc:
        mapped = map_backend_exception(exc, default_field="row")
        return {
            "row_index": row_index,
            "isin": row.term_sheet.isin,
            "status": "ERROR",
            "code": mapped.code,
            "message": mapped.message,
            "fields": mapped.fields,
        }


async def _extract_rows_and_workers(request: Request) -> tuple[list[tuple[int, dict[str, Any] | BatchRowInput]], int]:
    ctype = request.headers.get("content-type", "")
    if "multipart/form-data" in ctype:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise ApiAdapterError(422, "VALIDATION_ERROR", "Upload file is required.")
        raw_bytes = await upload.read()
        if len(raw_bytes) > MAX_UPLOAD_BYTES:
            raise ApiAdapterError(413, "UPLOAD_TOO_LARGE", "Upload exceeds 10 MiB limit.")
        workers = int(str(form.get("workers", "1")))
        if workers not in (1, 2, 4):
            raise ApiAdapterError(422, "VALIDATION_ERROR", "workers must be 1, 2, or 4.")
        filename = str(getattr(upload, "filename", "batch.csv")).lower()
        text = raw_bytes.decode("utf-8-sig")
        if filename.endswith(".json") or text.lstrip().startswith("{") or text.lstrip().startswith("["):
            data = json.loads(text)
            rows_list = data["rows"] if isinstance(data, dict) else data
            parsed = BatchJsonRequest.model_validate({"workers": workers, "rows": rows_list})
            return [((r.row_index or idx), r) for idx, r in enumerate(parsed.rows, start=1)], parsed.workers
        csv_rows = _parse_csv_batch_rows(text)
        return [(item["row_index"], item["raw"]) for item in csv_rows], workers

    body = await request.body()
    if len(body) > MAX_UPLOAD_BYTES:
        raise ApiAdapterError(413, "UPLOAD_TOO_LARGE", "Request body exceeds 10 MiB limit.")
    payload = json.loads(body)
    req = BatchJsonRequest.model_validate(payload)
    return [((r.row_index or idx), r) for idx, r in enumerate(req.rows, start=1)], req.workers


@router.post("/batch/validate", response_class=CanonicalJSONResponse)
async def validate_batch(request: Request) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    items, _ = await _extract_rows_and_workers(request)
    valid_count = 0
    invalid_rows: list[dict[str, Any]] = []
    preview_rows: list[dict[str, Any]] = []

    for row_idx, item in items:
        res = (
            _validate_structured_row(row_idx, item)
            if isinstance(item, BatchRowInput)
            else _validate_single_raw_row(row_idx, item)
        )
        if isinstance(res, dict):
            invalid_rows.append(res)
            if len(preview_rows) < 100:
                preview_rows.append(
                    {
                        "row_index": row_idx,
                        "isin": res["isin"],
                        "status": "INVALID",
                        "error": res["message"],
                    }
                )
        else:
            spec, settle_date, qt = res
            valid_count += 1
            if len(preview_rows) < 100:
                preview_rows.append(
                    {
                        "row_index": row_idx,
                        "isin": spec.isin,
                        "status": "VALID",
                        "settlement_date": settle_date.isoformat(),
                        "quote_type": qt.quote_type,
                        "quote_value": format_decimal_fixed(qt.value),
                    }
                )

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "total_count": len(items),
        "valid_count": valid_count,
        "invalid_count": len(invalid_rows),
        "preview_rows": preview_rows,
        "invalid_rows": invalid_rows,
    }


@router.post("/batch", response_class=CanonicalJSONResponse)
async def run_batch(request: Request) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    items, workers = await _extract_rows_and_workers(request)

    valid_yield_entries: list[tuple[int, BondSpec, date, Decimal, str]] = []
    valid_price_entries: list[tuple[int, BondSpec, date, QuoteInput]] = []
    result_by_idx: dict[int, dict[str, Any]] = {}

    for row_idx, item in items:
        res = (
            _validate_structured_row(row_idx, item)
            if isinstance(item, BatchRowInput)
            else _validate_single_raw_row(row_idx, item)
        )
        if isinstance(res, dict):
            result_by_idx[row_idx] = {
                "row_index": row_idx,
                "isin": res["isin"],
                "status": "ERROR",
                "clean_price_per_100": None,
                "dirty_price_per_100": None,
                "accrued_per_100": None,
                "yield_percent": None,
                "error_code": res["code"],
                "error_message": res["message"],
                "fields": res["fields"],
            }
        else:
            spec, settle_date, qt = res
            if qt.quote_type == "YIELD":
                y_frac = scale_rate_to_fraction(qt.value, qt.yield_unit)
                valid_yield_entries.append((row_idx, spec, settle_date, y_frac, qt.compounding))
            else:
                valid_price_entries.append((row_idx, spec, settle_date, qt))

    # Group yield-quoted rows by (settlement_date, compounding) so price_batch_decimal executes deterministically
    grouped: dict[tuple[date, str], list[tuple[int, BondSpec, Decimal]]] = {}
    for row_idx, spec, settle_date, y_frac, comp_str in valid_yield_entries:
        grouped.setdefault((settle_date, comp_str), []).append((row_idx, spec, y_frac))

    for (settle_date, comp_str), entries in grouped.items():
        specs_grp = [e[1] for e in entries]
        yields_grp = [e[2] for e in entries]
        try:
            batch_out = price_batch_decimal(
                specs_grp,
                settle_date,
                yields_grp,
                workers=workers,
                compounding=Compounding(comp_str),
            )
            for (row_idx, _, _), pr in zip(entries, batch_out, strict=True):
                result_by_idx[row_idx] = {
                    "row_index": row_idx,
                    "isin": pr.isin,
                    "status": "OK",
                    "clean_price_per_100": format_decimal_fixed(pr.clean_price_per_100.amount),
                    "dirty_price_per_100": format_decimal_fixed(pr.dirty_price_per_100.amount),
                    "accrued_per_100": format_decimal_fixed(pr.accrued_per_100.amount),
                    "yield_percent": format_decimal_fixed(fraction_to_percent(pr.ytm)),
                    "error_code": None,
                    "error_message": None,
                    "fields": [],
                }
        except Exception:
            # Fallback per-row isolation so one bad yield does not drop valid siblings
            for row_idx, spec, y_frac in entries:
                try:
                    pr = _PRICER.price_from_yield(spec, settle_date, y_frac, compounding=Compounding(comp_str))
                    result_by_idx[row_idx] = {
                        "row_index": row_idx,
                        "isin": pr.isin,
                        "status": "OK",
                        "clean_price_per_100": format_decimal_fixed(pr.clean_price_per_100.amount),
                        "dirty_price_per_100": format_decimal_fixed(pr.dirty_price_per_100.amount),
                        "accrued_per_100": format_decimal_fixed(pr.accrued_per_100.amount),
                        "yield_percent": format_decimal_fixed(fraction_to_percent(pr.ytm)),
                        "error_code": None,
                        "error_message": None,
                        "fields": [],
                    }
                except Exception as row_exc:
                    mapped = map_backend_exception(row_exc, default_field="quote_value")
                    result_by_idx[row_idx] = {
                        "row_index": row_idx,
                        "isin": spec.isin,
                        "status": "ERROR",
                        "clean_price_per_100": None,
                        "dirty_price_per_100": None,
                        "accrued_per_100": None,
                        "yield_percent": None,
                        "error_code": mapped.code,
                        "error_message": mapped.message,
                        "fields": mapped.fields,
                    }

    # Price-quoted rows solve YTM individually
    for row_idx, spec, settle_date, qt in valid_price_entries:
        try:
            comp = Compounding(qt.compounding)
            ytm_sol = _PRICER.yield_from_price(
                spec,
                settle_date,
                PricePer100(amount=qt.value),
                is_clean=(qt.quote_type == "CLEAN_PRICE"),
                compounding=comp,
            )
            pr = _PRICER.price_from_yield(spec, settle_date, ytm_sol, compounding=comp)
            result_by_idx[row_idx] = {
                "row_index": row_idx,
                "isin": pr.isin,
                "status": "OK",
                "clean_price_per_100": format_decimal_fixed(pr.clean_price_per_100.amount),
                "dirty_price_per_100": format_decimal_fixed(pr.dirty_price_per_100.amount),
                "accrued_per_100": format_decimal_fixed(pr.accrued_per_100.amount),
                "yield_percent": format_decimal_fixed(fraction_to_percent(pr.ytm)),
                "error_code": None,
                "error_message": None,
                "fields": [],
            }
        except Exception as row_exc:
            mapped = map_backend_exception(row_exc, default_field="quote_value")
            result_by_idx[row_idx] = {
                "row_index": row_idx,
                "isin": spec.isin,
                "status": "ERROR",
                "clean_price_per_100": None,
                "dirty_price_per_100": None,
                "accrued_per_100": None,
                "yield_percent": None,
                "error_code": mapped.code,
                "error_message": mapped.message,
                "fields": mapped.fields,
            }

    ordered_rows = [result_by_idx[idx] for idx, _ in items]
    ok_count = sum(1 for r in ordered_rows if r["status"] == "OK")
    err_count = len(ordered_rows) - ok_count
    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    elapsed_str = format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001")))

    job_id = str(uuid.uuid4())
    _JOBS[job_id] = {
        "job_id": job_id,
        "status": "COMPLETED",
        "workers": workers,
        "progress_supported": False,
        "progress": None,
        "cancellation_supported": False,
        "counts": {
            "total": len(ordered_rows),
            "succeeded": ok_count,
            "failed": err_count,
        },
        "elapsed_ms": elapsed_str,
        "rows": ordered_rows,
    }
    while len(_JOBS) > _MAX_JOBS:
        _JOBS.popitem(last=False)

    return {
        "duration_ms": elapsed_str,
        "git_sha": get_engine_git_sha(),
        "job_id": job_id,
        "status": "COMPLETED",
        "progress_supported": False,
        "progress": None,
        "cancellation_supported": False,
        "counts": _JOBS[job_id]["counts"],
    }


@router.get("/batch/{job_id}", response_class=CanonicalJSONResponse)
def get_batch_status(job_id: str) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    job = _JOBS.get(job_id)
    if job is None:
        raise ApiAdapterError(404, "BATCH_JOB_NOT_FOUND", f"Batch job {job_id!r} not found.")
    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "job_id": job["job_id"],
        "status": job["status"],
        "progress_supported": job["progress_supported"],
        "progress": job["progress"],
        "cancellation_supported": job["cancellation_supported"],
        "counts": job["counts"],
        "elapsed_ms": job["elapsed_ms"],
    }


@router.get("/batch/{job_id}/results", response_class=CanonicalJSONResponse)
def get_batch_results(
    job_id: str,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
    status_filter: str = Query(default="ALL"),
    sort_by: str = Query(default="row_index"),
    sort_dir: str = Query(default="asc"),
    search: str = Query(default=""),
) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    job = _JOBS.get(job_id)
    if job is None:
        raise ApiAdapterError(404, "BATCH_JOB_NOT_FOUND", f"Batch job {job_id!r} not found.")

    rows: list[dict[str, Any]] = list(job["rows"])
    if status_filter in ("OK", "ERROR"):
        rows = [r for r in rows if r["status"] == status_filter]
    if search.strip():
        q = search.strip().lower()
        rows = [
            r
            for r in rows
            if q in str(r["isin"]).lower()
            or (r["error_code"] and q in str(r["error_code"]).lower())
            or (r["error_message"] and q in str(r["error_message"]).lower())
        ]

    reverse = sort_dir.lower() == "desc"
    if sort_by in ("clean_price_per_100", "dirty_price_per_100", "accrued_per_100", "yield_percent"):
        def num_key(row: dict[str, Any]) -> tuple[int, Decimal]:
            val = row.get(sort_by)
            return (1, Decimal(0)) if val is None else (0, Decimal(val))
        rows.sort(key=num_key, reverse=reverse)
    elif sort_by in ("isin", "status", "error_code"):
        rows.sort(key=lambda r: str(r.get(sort_by) or ""), reverse=reverse)
    else:
        rows.sort(key=lambda r: int(r["row_index"]), reverse=reverse)

    total_filtered = len(rows)
    page_rows = rows[offset : offset + limit]
    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "job_id": job_id,
        "offset": offset,
        "limit": limit,
        "total_filtered": total_filtered,
        "counts": job["counts"],
        "rows": page_rows,
    }


@router.get("/batch/{job_id}/export")
def export_batch_results(job_id: str, fmt: str = Query(default="csv")) -> Response:
    job = _JOBS.get(job_id)
    if job is None:
        raise ApiAdapterError(404, "BATCH_JOB_NOT_FOUND", f"Batch job {job_id!r} not found.")
    rows: list[dict[str, Any]] = job["rows"]
    if fmt == "json":
        return CanonicalJSONResponse({"job_id": job_id, "counts": job["counts"], "rows": rows})

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "row_index",
            "isin",
            "status",
            "clean_price_per_100",
            "dirty_price_per_100",
            "accrued_per_100",
            "yield_percent",
            "error_code",
            "error_message",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r["row_index"],
                r["isin"],
                r["status"],
                r["clean_price_per_100"] or "",
                r["dirty_price_per_100"] or "",
                r["accrued_per_100"] or "",
                r["yield_percent"] or "",
                r["error_code"] or "",
                r["error_message"] or "",
            ]
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="bondiq_batch_{job_id[:8]}.csv"'},
    )
