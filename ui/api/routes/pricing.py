"""Pricing, risk, scenario price-vs-yield, and cash-flow schedule routes."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
import time
from typing import Any

from fastapi import APIRouter

from bond_engine.calendars import HolidayCalendar
from bond_engine.pricer import ExactDecimalPricer, PricingResult
from bond_engine.schedule import generate_schedule
from bond_engine.types import (
    PRECISION_DIGITS,
    BondSpec,
    Compounding,
    DayCountConvention,
    Frequency,
    PricePer100,
    UnsupportedConventionError,
)
from ui.api.errors import ApiAdapterError, map_backend_exception
from ui.api.schemas import (
    CashFlowsRequest,
    PriceRequest,
    RiskRequest,
    ScenarioRequest,
    SettlementInput,
    TermSheetInput,
)
from ui.api.serializer import (
    CanonicalJSONResponse,
    format_compact_decimal,
    format_decimal_fixed,
    fraction_to_percent,
    get_engine_git_sha,
    round_decimal_fixed,
    scale_rate_to_fraction,
    step_t_plus_settlement,
)

router = APIRouter(prefix="/api/v1", tags=["pricing"])
_PRICER = ExactDecimalPricer()


def _resolve_spec_and_settlement(
    ts: TermSheetInput,
    stl: SettlementInput,
    override_face_value: Decimal | None = None,
) -> tuple[BondSpec, date, HolidayCalendar | None]:
    """Validate and build real backend BondSpec, settlement date, and optional calendar."""
    try:
        dc = DayCountConvention(ts.day_count)
    except ValueError as exc:
        raise ApiAdapterError(
            422,
            "UNSUPPORTED_CONVENTION",
            f"Unsupported day-count convention: {ts.day_count!r}",
            [{"path": "term_sheet.day_count", "message": f"Unsupported day count {ts.day_count!r}"}],
        ) from exc

    try:
        freq = Frequency(ts.frequency)
    except ValueError as exc:
        raise ApiAdapterError(
            422,
            "VALIDATION_ERROR",
            f"Unsupported frequency: {ts.frequency!r}",
            [{"path": "term_sheet.frequency", "message": f"Unsupported frequency {ts.frequency!r}"}],
        ) from exc

    custom_cal: HolidayCalendar | None = None
    cal_name = "WEEKEND"
    if stl.calendar_mode == "CUSTOM":
        if stl.custom_calendar is None:
            raise ApiAdapterError(
                422,
                "CALENDAR_VALIDATION_ERROR",
                "Custom calendar mode requires custom_calendar details with provenance.",
                [{"path": "settlement.custom_calendar", "message": "Provide custom calendar provenance and dates."}],
            )
        custom_cal = HolidayCalendar(
            name=stl.custom_calendar.name,
            provenance=stl.custom_calendar.provenance,
            holidays=tuple(stl.custom_calendar.holidays),
        )
        cal_name = custom_cal.name

    coupon_fraction = scale_rate_to_fraction(ts.coupon_rate, ts.coupon_rate_unit)
    face = override_face_value if override_face_value is not None else ts.face_value

    spec = BondSpec(
        isin=ts.isin,
        bond_type=ts.bond_type,
        currency=ts.currency,
        face_value=face,
        coupon_rate=coupon_fraction,
        frequency=freq,
        day_count=dc,
        business_day_convention=stl.business_day_convention,
        calendar_name=cal_name,
        issue_date=ts.issue_date,
        maturity_date=ts.maturity_date,
        dated_date=ts.dated_date,
        end_of_month=ts.end_of_month,
        floating_spread=ts.floating_spread,
        floating_index=ts.floating_index,
        is_callable=ts.is_callable,
        is_puttable=ts.is_puttable,
        is_inflation_linked=ts.is_inflation_linked,
        is_perpetual=ts.is_perpetual,
        is_defaulted=ts.is_defaulted,
        ex_coupon_days=ts.ex_coupon_days,
        amortization_schedule=tuple(ts.amortization_schedule),
        stub_rule=ts.stub_rule,
        discount_curve=ts.discount_curve,
    )

    if stl.mode == "T_PLUS":
        if stl.t_plus is None or stl.t_plus < 0 or stl.t_plus > 5:
            raise ApiAdapterError(
                422,
                "VALIDATION_ERROR",
                "T+n settlement requires t_plus in 0..5.",
                [{"path": "settlement.t_plus", "message": "Choose T+0 through T+5."}],
            )
        base_trade = stl.trade_date or ts.issue_date
        settle_date = step_t_plus_settlement(base_trade, stl.t_plus, custom_cal)
    else:
        if stl.settlement_date is None:
            raise ApiAdapterError(
                422,
                "VALIDATION_ERROR",
                "Explicit settlement mode requires settlement_date.",
                [{"path": "settlement.settlement_date", "message": "Settlement date is required."}],
            )
        settle_date = stl.settlement_date

    # Validate schedule alignment immediately (rejects stubs with UnsupportedConventionError)
    _ = generate_schedule(spec, custom_calendar=custom_cal)
    return spec, settle_date, custom_cal


def _price_from_quote(
    spec: BondSpec,
    settle_date: date,
    custom_cal: HolidayCalendar | None,
    quote_type: str,
    quote_value: Decimal,
    yield_unit: str,
    compounding_str: str,
    compounding_freq: int | None,
) -> PricingResult:
    comp = Compounding(compounding_str)
    sched = generate_schedule(spec, custom_calendar=custom_cal)
    if quote_type == "YIELD":
        y_frac = scale_rate_to_fraction(quote_value, yield_unit)
        return _PRICER.price_from_yield(
            spec,
            settle_date,
            y_frac,
            compounding=comp,
            compounding_freq=compounding_freq,
            schedule=sched,
            custom_calendar=custom_cal,
        )

    is_clean = quote_type == "CLEAN_PRICE"
    solved_ytm = _PRICER.yield_from_price(
        spec,
        settle_date,
        PricePer100(amount=quote_value),
        is_clean=is_clean,
        compounding=comp,
        compounding_freq=compounding_freq,
        schedule=sched,
        custom_calendar=custom_cal,
    )
    return _PRICER.price_from_yield(
        spec,
        settle_date,
        solved_ytm,
        compounding=comp,
        compounding_freq=compounding_freq,
        schedule=sched,
        custom_calendar=custom_cal,
    )


@router.post("/price", response_class=CanonicalJSONResponse)
def price_bond(req: PriceRequest) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    try:
        nominal_override = (
            req.cash_mode.trade_nominal
            if req.cash_mode.enabled and req.cash_mode.trade_nominal is not None
            else None
        )
        spec, settle_date, custom_cal = _resolve_spec_and_settlement(
            req.term_sheet,
            req.settlement,
            override_face_value=nominal_override,
        )
        sched = generate_schedule(spec, custom_calendar=custom_cal)
        res = _price_from_quote(
            spec,
            settle_date,
            custom_cal,
            req.quote.quote_type,
            req.quote.value,
            req.quote.yield_unit,
            req.quote.compounding,
            req.quote.compounding_freq,
        )
    except Exception as exc:
        raise map_backend_exception(exc, default_field="term_sheet") from exc

    prev_coupon: str | None = None
    next_coupon: str | None = None
    any_payment_adjusted = any(cf.payment_date != cf.accrual_end for cf in sched)
    for cf in sched:
        if cf.accrual_start <= settle_date < cf.accrual_end:
            prev_coupon = cf.accrual_start.isoformat()
            next_coupon = cf.accrual_end.isoformat()
            break
    if prev_coupon is None and sched:
        if settle_date <= sched[0].accrual_start:
            prev_coupon = sched[0].accrual_start.isoformat()
            next_coupon = sched[0].accrual_end.isoformat()

    dp = req.cash_mode.rounding_dp if req.cash_mode.enabled and req.cash_mode.rounding_dp is not None else 2
    rmode = (
        req.cash_mode.rounding_mode
        if req.cash_mode.enabled and req.cash_mode.rounding_mode is not None
        else "HALF_EVEN"
    )

    clean_100 = res.clean_price_per_100.amount
    dirty_100 = res.dirty_price_per_100.amount
    acc_100 = res.accrued_per_100.amount
    clean_cash = res.clean_cash.amount
    dirty_cash = res.dirty_cash.amount
    acc_cash = res.accrued_cash.amount

    settlement_consideration = (
        {
            "exact": format_decimal_fixed(dirty_cash),
            "rounded": round_decimal_fixed(dirty_cash, dp, rmode),
            "currency": res.dirty_cash.currency,
            "rounding_dp": dp,
            "rounding_mode": rmode,
        }
        if req.cash_mode.enabled
        else None
    )

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "isin": res.isin,
        "settlement_date": res.settlement_date.isoformat(),
        "currency": res.dirty_cash.currency,
        "price_per_100": {
            "clean": {
                "exact": format_decimal_fixed(clean_100),
                "rounded": round_decimal_fixed(clean_100, 6, rmode),
            },
            "dirty": {
                "exact": format_decimal_fixed(dirty_100),
                "rounded": round_decimal_fixed(dirty_100, 6, rmode),
            },
            "accrued": {
                "exact": format_decimal_fixed(acc_100),
                "rounded": round_decimal_fixed(acc_100, 6, rmode),
            },
        },
        "cash_amount": {
            "clean": {
                "exact": format_decimal_fixed(clean_cash),
                "rounded": round_decimal_fixed(clean_cash, dp, rmode),
                "currency": res.clean_cash.currency,
            },
            "dirty": {
                "exact": format_decimal_fixed(dirty_cash),
                "rounded": round_decimal_fixed(dirty_cash, dp, rmode),
                "currency": res.dirty_cash.currency,
            },
            "accrued": {
                "exact": format_decimal_fixed(acc_cash),
                "rounded": round_decimal_fixed(acc_cash, dp, rmode),
                "currency": res.accrued_cash.currency,
            },
        },
        "settlement_consideration": settlement_consideration,
        "yield": {
            "fraction": format_decimal_fixed(res.ytm),
            "percent": format_decimal_fixed(fraction_to_percent(res.ytm)),
            "display_percent": format_compact_decimal(
                fraction_to_percent(res.ytm),
                max_dp=4,
                min_dp=2,
                mode=rmode,
            ),
            "compounding": req.quote.compounding,
            "unit": req.quote.yield_unit,
        },
        "details": {
            "previous_coupon_date": prev_coupon,
            "next_coupon_date": next_coupon,
            "payment_date_adjusted": any_payment_adjusted,
            "rounding_policy": f"{rmode} ({dp} dp cash / 6 dp per-100)"
            if req.cash_mode.enabled
            else "Unrounded exact Decimal50 (display 6 dp)",
            "applied_conventions": {
                "bond_type": spec.bond_type.value if hasattr(spec.bond_type, "value") else str(spec.bond_type),
                "day_count": spec.day_count.value,
                "frequency": spec.frequency.name,
                "business_day_convention": spec.business_day_convention.value
                if hasattr(spec.business_day_convention, "value")
                else str(spec.business_day_convention),
                "calendar": spec.calendar_name,
                "end_of_month": spec.end_of_month,
            },
        },
    }


@router.post("/risk", response_class=CanonicalJSONResponse)
def risk_metrics(req: RiskRequest) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    try:
        spec, settle_date, custom_cal = _resolve_spec_and_settlement(req.term_sheet, req.settlement)
        res = _price_from_quote(
            spec,
            settle_date,
            custom_cal,
            req.quote.quote_type,
            req.quote.value,
            req.quote.yield_unit,
            req.quote.compounding,
            req.quote.compounding_freq,
        )
    except Exception as exc:
        raise map_backend_exception(exc, default_field="term_sheet") from exc

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    ytm_pct = fraction_to_percent(res.ytm)
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "isin": res.isin,
        "settlement_date": res.settlement_date.isoformat(),
        "ytm_fraction": format_decimal_fixed(res.ytm),
        "ytm_percent": format_decimal_fixed(ytm_pct),
        "macaulay_duration": format_decimal_fixed(res.macaulay_duration),
        "modified_duration": format_decimal_fixed(res.modified_duration),
        "convexity": format_decimal_fixed(res.convexity),
        "dv01_per_100": format_decimal_fixed(res.dv01_per_100),
        "dv01_cash": {
            "amount": format_decimal_fixed(res.dv01_cash.amount),
            "currency": res.dv01_cash.currency,
        },
        "display": {
            "ytm_percent": format_compact_decimal(ytm_pct, max_dp=4, min_dp=2),
            "macaulay_duration": format_compact_decimal(res.macaulay_duration, max_dp=4, min_dp=2),
            "modified_duration": format_compact_decimal(res.modified_duration, max_dp=4, min_dp=2),
            "convexity": format_compact_decimal(res.convexity, max_dp=4, min_dp=2),
            "dv01_per_100": format_compact_decimal(res.dv01_per_100, max_dp=6, min_dp=4),
            "dv01_cash_amount": format_compact_decimal(res.dv01_cash.amount, max_dp=2, min_dp=2),
        },
        "risk_contribution_supported": False,
    }


@router.post("/scenario/price-yield", response_class=CanonicalJSONResponse)
def scenario_price_yield(req: ScenarioRequest) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    if req.num_points < 2 or req.num_points > 201:
        raise ApiAdapterError(
            422,
            "VALIDATION_ERROR",
            "num_points must be between 2 and 201.",
            [{"path": "num_points", "message": "Allowed range is 2..201."}],
        )
    if req.yields is not None and len(req.yields) > 201:
        raise ApiAdapterError(
            422,
            "VALIDATION_ERROR",
            "yields list cannot exceed 201 points.",
            [{"path": "yields", "message": "Maximum 201 scenario points allowed."}],
        )

    try:
        spec, settle_date, custom_cal = _resolve_spec_and_settlement(req.term_sheet, req.settlement)
        sched = generate_schedule(spec, custom_calendar=custom_cal)
        comp = Compounding(req.compounding)
        base_y_frac = scale_rate_to_fraction(req.base_yield, req.yield_unit)
        base_res = _PRICER.price_from_yield(
            spec,
            settle_date,
            base_y_frac,
            compounding=comp,
            compounding_freq=req.compounding_freq,
            schedule=sched,
            custom_calendar=custom_cal,
        )

        yield_grid_frac: list[Decimal] = []
        if req.yields is not None:
            for y_raw in req.yields:
                yield_grid_frac.append(scale_rate_to_fraction(y_raw, req.yield_unit))
        else:
            with localcontext() as ctx:
                ctx.prec = PRECISION_DIGITS
                if req.start_yield is not None and req.end_yield is not None:
                    start_f = scale_rate_to_fraction(req.start_yield, req.yield_unit)
                    end_f = scale_rate_to_fraction(req.end_yield, req.yield_unit)
                else:
                    spread = Decimal("0.03")  # +/- 300 bps around base yield
                    start_f = max(Decimal("-0.05"), base_y_frac - spread)
                    end_f = base_y_frac + spread
                if end_f <= start_f:
                    raise ApiAdapterError(
                        422,
                        "VALIDATION_ERROR",
                        "end_yield must exceed start_yield.",
                        [{"path": "end_yield", "message": "Must be strictly greater than start_yield."}],
                    )
                step = (end_f - start_f) / Decimal(req.num_points - 1)
                for i in range(req.num_points):
                    yield_grid_frac.append(start_f + step * Decimal(i))

        points: list[dict[str, str]] = []
        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            for y_f in yield_grid_frac:
                r = _PRICER.price_from_yield(
                    spec,
                    settle_date,
                    y_f,
                    compounding=comp,
                    compounding_freq=req.compounding_freq,
                    schedule=sched,
                    custom_calendar=custom_cal,
                )
                d_clean = r.clean_price_per_100.amount - base_res.clean_price_per_100.amount
                d_dirty = r.dirty_price_per_100.amount - base_res.dirty_price_per_100.amount
                y_pct = fraction_to_percent(y_f)
                points.append(
                    {
                        "yield_fraction": format_decimal_fixed(y_f),
                        "yield_percent": format_decimal_fixed(y_pct),
                        "display_yield_percent": format_compact_decimal(y_pct, max_dp=4, min_dp=2),
                        "clean_price_per_100": format_decimal_fixed(r.clean_price_per_100.amount),
                        "display_clean_price_per_100": format_compact_decimal(
                            r.clean_price_per_100.amount, max_dp=6, min_dp=2
                        ),
                        "dirty_price_per_100": format_decimal_fixed(r.dirty_price_per_100.amount),
                        "display_dirty_price_per_100": format_compact_decimal(
                            r.dirty_price_per_100.amount, max_dp=6, min_dp=2
                        ),
                        "delta_clean_per_100": format_decimal_fixed(d_clean),
                        "display_delta_clean_per_100": format_compact_decimal(d_clean, max_dp=6, min_dp=2),
                        "delta_dirty_per_100": format_decimal_fixed(d_dirty),
                    }
                )
    except Exception as exc:
        raise map_backend_exception(exc, default_field="base_yield") from exc

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "isin": spec.isin,
        "base_yield_fraction": format_decimal_fixed(base_y_frac),
        "base_yield_percent": format_decimal_fixed(fraction_to_percent(base_y_frac)),
        "base_clean_price_per_100": format_decimal_fixed(base_res.clean_price_per_100.amount),
        "base_dirty_price_per_100": format_decimal_fixed(base_res.dirty_price_per_100.amount),
        "points": points,
    }


@router.post("/cashflows", response_class=CanonicalJSONResponse)
def get_cashflows(req: CashFlowsRequest) -> dict[str, Any]:
    t0 = time.perf_counter_ns()
    try:
        spec, settle_date, custom_cal = _resolve_spec_and_settlement(req.term_sheet, req.settlement)
        sched = generate_schedule(spec, custom_calendar=custom_cal)
    except Exception as exc:
        raise map_backend_exception(exc, default_field="term_sheet") from exc

    events: list[dict[str, Any]] = []
    remaining_total = Decimal(0)
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        n = len(sched)
        for idx, cf in enumerate(sched):
            is_last = idx == n - 1
            # Matches ExactDecimalPricer._future_cashflows_per_100_and_periods line 131
            is_paid = cf.accrual_end <= settle_date
            if is_paid:
                status = "paid"
            elif is_last:
                status = "final"
                remaining_total += cf.total_cash.amount
            else:
                status = "upcoming"
                remaining_total += cf.total_cash.amount

            has_cpn = cf.coupon_cash.amount > Decimal(0)
            has_prin = cf.principal_cash.amount > Decimal(0)
            if has_cpn and has_prin:
                event_kind = "coupon_and_redemption"
            elif has_prin:
                event_kind = "redemption"
            else:
                event_kind = "coupon"

            events.append(
                {
                    "period_index": cf.period_index,
                    "accrual_start": cf.accrual_start.isoformat(),
                    "accrual_end": cf.accrual_end.isoformat(),
                    "coupon_date": cf.accrual_end.isoformat(),
                    "payment_date": cf.payment_date.isoformat(),
                    "payment_adjusted": cf.payment_date != cf.accrual_end,
                    "coupon_cash": format_decimal_fixed(cf.coupon_cash.amount),
                    "principal_cash": format_decimal_fixed(cf.principal_cash.amount),
                    "amount": {
                        "amount": format_decimal_fixed(cf.total_cash.amount),
                        "currency": cf.total_cash.currency,
                    },
                    "event_kind": event_kind,
                    "status": status,
                }
            )

    elapsed_ms = Decimal(time.perf_counter_ns() - t0) / Decimal("1000000")
    return {
        "duration_ms": format_decimal_fixed(elapsed_ms.quantize(Decimal("0.001"))),
        "git_sha": get_engine_git_sha(),
        "isin": spec.isin,
        "settlement_date": settle_date.isoformat(),
        "currency": spec.currency,
        "event_count": len(events),
        "per_cashflow_pv_supported": False,
        "remaining_cash_total": {
            "amount": format_decimal_fixed(remaining_total),
            "currency": spec.currency,
        },
        "events": events,
    }
