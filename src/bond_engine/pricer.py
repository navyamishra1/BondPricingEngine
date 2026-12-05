"""Tier 1 50-digit Decimal-only bond pricer and analytical risk calculator."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from typing import Any, Sequence

from pydantic import BaseModel, ConfigDict

from bond_engine.calendars import HolidayCalendar
from bond_engine.day_count import day_count_fraction_decimal
from bond_engine.schedule import generate_schedule
from bond_engine.types import (
    PRECISION_DIGITS,
    BondSpec,
    CashAmount,
    CashFlow,
    Compounding,
    Frequency,
    PricePer100,
    PricingConvergenceError,
    StrictDate,
    StrictDecimal,
    TermSheetValidationError,
    UnsupportedConventionError,
    _validate_strict_decimal,
)

_HUNDRED = Decimal(100)
_TEN_THOUSAND = Decimal(10_000)


class PricingResult(BaseModel):
    """Immutable Tier 1 valuation result with strict PricePer100 vs CashAmount separation."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    isin: str
    settlement_date: StrictDate
    dirty_price_per_100: PricePer100
    clean_price_per_100: PricePer100
    accrued_per_100: PricePer100
    dirty_cash: CashAmount
    clean_cash: CashAmount
    accrued_cash: CashAmount
    ytm: StrictDecimal
    macaulay_duration: StrictDecimal
    modified_duration: StrictDecimal
    dv01_per_100: StrictDecimal
    dv01_cash: CashAmount
    convexity: StrictDecimal


class ExactDecimalPricer:
    """50-digit Decimal deterministic Tier 1 fixed-income pricer (zero binary floats)."""

    def accrued_interest_per_100(
        self,
        spec: BondSpec,
        settlement_date: date,
        schedule: Sequence[CashFlow] | None = None,
        custom_calendar: HolidayCalendar | None = None,
    ) -> PricePer100:
        """Compute exact accrued interest quoted per 100 units of face value."""
        dated = spec.dated_date
        assert dated is not None
        if settlement_date <= dated or settlement_date >= spec.maturity_date:
            return PricePer100(amount=Decimal(0))
        if spec.frequency == Frequency.ZERO:
            return PricePer100(amount=Decimal(0))

        sched = tuple(schedule) if schedule is not None else generate_schedule(spec, custom_calendar)
        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            for cf in sched:
                if cf.accrual_start <= settlement_date < cf.accrual_end:
                    acc_dcf = day_count_fraction_decimal(
                        cf.accrual_start,
                        settlement_date,
                        spec.day_count,
                        ref_start=cf.ref_start,
                        ref_end=cf.ref_end,
                        frequency=spec.frequency,
                        is_termination_date=False,
                    )
                    return PricePer100(amount=_HUNDRED * cf.coupon_rate * acc_dcf)
        return PricePer100(amount=Decimal(0))

    def accrued_interest_cash(
        self,
        spec: BondSpec,
        settlement_date: date,
        schedule: Sequence[CashFlow] | None = None,
        custom_calendar: HolidayCalendar | None = None,
    ) -> CashAmount:
        """Compute exact accrued interest in monetary CashAmount units."""
        per_100 = self.accrued_interest_per_100(spec, settlement_date, schedule, custom_calendar)
        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            cash_val = per_100.amount * (spec.face_value / _HUNDRED)
        return CashAmount(amount=cash_val, currency=spec.currency)

    def _future_cashflows_per_100_and_periods(
        self,
        spec: BondSpec,
        settlement_date: date,
        schedule: Sequence[CashFlow] | None = None,
        compounding_freq: int | None = None,
        custom_calendar: HolidayCalendar | None = None,
    ) -> tuple[list[tuple[Decimal, Decimal]], Decimal]:
        sched = tuple(schedule) if schedule is not None else generate_schedule(spec, custom_calendar)
        accrued_100 = self.accrued_interest_per_100(spec, settlement_date, sched, custom_calendar).amount
        freq_val = (
            compounding_freq
            if compounding_freq is not None
            else (2 if spec.frequency == Frequency.ZERO else spec.frequency.value)
        )
        if freq_val <= 0:
            raise TermSheetValidationError("compounding_freq must be positive.")
        freq_dec = Decimal(freq_val)

        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            scale_to_100 = _HUNDRED / spec.face_value
            items: list[tuple[Decimal, Decimal]] = []
            cum_periods = Decimal(0)
            first_seen = False

            for idx, cf in enumerate(sched):
                if cf.accrual_end <= settlement_date:
                    continue

                amt_100 = cf.total_cash.amount * scale_to_100
                if spec.frequency == Frequency.ZERO:
                    t_years = day_count_fraction_decimal(
                        max(settlement_date, cf.accrual_start),
                        cf.accrual_end,
                        spec.day_count,
                        frequency=Frequency.ANNUAL,
                        is_termination_date=True,
                    )
                    items.append((amt_100, t_years * freq_dec))
                    continue

                if not first_seen:
                    first_seen = True
                    eff_start = max(settlement_date, cf.accrual_start)
                    rem_dcf = day_count_fraction_decimal(
                        eff_start,
                        cf.accrual_end,
                        spec.day_count,
                        ref_start=cf.ref_start,
                        ref_end=cf.ref_end,
                        frequency=spec.frequency,
                        is_termination_date=(idx == len(sched) - 1),
                    )
                    cum_periods = rem_dcf * freq_dec
                    items.append((amt_100, cum_periods))
                else:
                    cum_periods += cf.day_count_fraction * freq_dec
                    items.append((amt_100, cum_periods))

            return items, accrued_100

    def price_from_yield(
        self,
        spec: BondSpec,
        settlement_date: date,
        ytm: Decimal | int | str,
        *,
        compounding: Compounding = Compounding.PERIODIC,
        compounding_freq: int | None = None,
        schedule: Sequence[CashFlow] | None = None,
        custom_calendar: HolidayCalendar | None = None,
    ) -> PricingResult:
        """Price a Tier 1 bond from YTM using exclusively 50-digit Decimal arithmetic."""
        if settlement_date >= spec.maturity_date:
            raise TermSheetValidationError(
                f"settlement_date ({settlement_date}) must precede maturity_date ({spec.maturity_date})."
            )
        y_dec = _validate_strict_decimal(ytm)
        freq_val = (
            compounding_freq
            if compounding_freq is not None
            else (2 if spec.frequency == Frequency.ZERO else spec.frequency.value)
        )
        m = Decimal(freq_val)

        if compounding == Compounding.PERIODIC and y_dec <= -m:
            raise PricingConvergenceError(
                f"Periodic yield ({y_dec}) must strictly exceed -{m} to avoid discounting singularity."
            )

        items, accrued_100 = self._future_cashflows_per_100_and_periods(
            spec,
            settlement_date,
            schedule=schedule,
            compounding_freq=freq_val,
            custom_calendar=custom_calendar,
        )
        if not items:
            raise TermSheetValidationError(
                f"Bond {spec.isin} has no future cash flows after {settlement_date}."
            )

        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS
            pv_100 = Decimal(0)
            dp_dy_100 = Decimal(0)
            d2p_dy2_100 = Decimal(0)
            mac_num = Decimal(0)

            if compounding == Compounding.PERIODIC:
                base = Decimal(1) + y_dec / m
                for amt_100, p_k in items:
                    t_years = p_k / m
                    df = base ** (-p_k)
                    pv_k = amt_100 * df
                    pv_100 += pv_k
                    mac_num += t_years * pv_k
                    dp_dy_100 -= t_years * pv_k / base
                    d2p_dy2_100 += t_years * (t_years + Decimal(1) / m) * pv_k / (base * base)
            elif compounding == Compounding.CONTINUOUS:
                for amt_100, p_k in items:
                    t_years = p_k / m
                    df = (-y_dec * t_years).exp()
                    pv_k = amt_100 * df
                    pv_100 += pv_k
                    mac_num += t_years * pv_k
                    dp_dy_100 -= t_years * pv_k
                    d2p_dy2_100 += (t_years * t_years) * pv_k
            else:  # SIMPLE
                for amt_100, p_k in items:
                    t_years = p_k / m
                    denom = Decimal(1) + y_dec * t_years
                    if denom <= Decimal(0):
                        raise PricingConvergenceError("Simple yield discount denominator <= 0.")
                    pv_k = amt_100 / denom
                    pv_100 += pv_k
                    mac_num += t_years * pv_k / denom
                    dp_dy_100 -= t_years * pv_k / denom
                    d2p_dy2_100 += Decimal(2) * (t_years * t_years) * pv_k / (denom * denom)

            clean_100 = pv_100 - accrued_100
            mac_dur = mac_num / pv_100 if pv_100 > Decimal(0) else Decimal(0)
            mod_dur = -dp_dy_100 / pv_100 if pv_100 > Decimal(0) else Decimal(0)
            conv = d2p_dy2_100 / pv_100 if pv_100 > Decimal(0) else Decimal(0)
            dv01_100 = -dp_dy_100 / _TEN_THOUSAND

            face_scale = spec.face_value / _HUNDRED
            dirty_cash = pv_100 * face_scale
            clean_cash = clean_100 * face_scale
            accrued_cash = accrued_100 * face_scale
            dv01_cash = dv01_100 * face_scale

        return PricingResult(
            isin=spec.isin,
            settlement_date=settlement_date,
            dirty_price_per_100=PricePer100(amount=pv_100),
            clean_price_per_100=PricePer100(amount=clean_100),
            accrued_per_100=PricePer100(amount=accrued_100),
            dirty_cash=CashAmount(amount=dirty_cash, currency=spec.currency),
            clean_cash=CashAmount(amount=clean_cash, currency=spec.currency),
            accrued_cash=CashAmount(amount=accrued_cash, currency=spec.currency),
            ytm=y_dec,
            macaulay_duration=mac_dur,
            modified_duration=mod_dur,
            dv01_per_100=dv01_100,
            dv01_cash=CashAmount(amount=dv01_cash, currency=spec.currency),
            convexity=conv,
        )

    def yield_from_price(
        self,
        spec: BondSpec,
        settlement_date: date,
        price_per_100: PricePer100 | Decimal | int | str,
        *,
        is_clean: bool = True,
        compounding: Compounding = Compounding.PERIODIC,
        compounding_freq: int | None = None,
        schedule: Sequence[CashFlow] | None = None,
        custom_calendar: HolidayCalendar | None = None,
        tol: Decimal = Decimal("1e-22"),
        max_iter: int = 120,
    ) -> Decimal:
        """Solve YTM from PricePer100 using safeguarded Newton-Raphson + bisection in Decimal50."""
        if settlement_date >= spec.maturity_date:
            raise TermSheetValidationError(
                f"settlement_date ({settlement_date}) must precede maturity_date ({spec.maturity_date})."
            )
        p_dec = (
            price_per_100.amount
            if isinstance(price_per_100, PricePer100)
            else _validate_strict_decimal(price_per_100)
        )
        freq_val = (
            compounding_freq
            if compounding_freq is not None
            else (2 if spec.frequency == Frequency.ZERO else spec.frequency.value)
        )
        m = Decimal(freq_val)

        items, accrued_100 = self._future_cashflows_per_100_and_periods(
            spec,
            settlement_date,
            schedule=schedule,
            compounding_freq=freq_val,
            custom_calendar=custom_calendar,
        )
        if not items:
            raise PricingConvergenceError(f"No future cash flows for {spec.isin} after {settlement_date}.")

        target_dirty_100 = p_dec + accrued_100 if is_clean else p_dec
        if target_dirty_100 <= Decimal(0):
            raise PricingConvergenceError(
                f"Target dirty price per 100 must be positive, got {target_dirty_100}."
            )

        with localcontext() as ctx:
            ctx.prec = PRECISION_DIGITS

            def eval_pv_and_deriv(y: Decimal) -> tuple[Decimal, Decimal]:
                pv = Decimal(0)
                dp = Decimal(0)
                if compounding == Compounding.PERIODIC:
                    base = Decimal(1) + y / m
                    for amt_100, p_k in items:
                        t_y = p_k / m
                        pv_k = amt_100 * (base ** (-p_k))
                        pv += pv_k
                        dp -= t_y * pv_k / base
                elif compounding == Compounding.CONTINUOUS:
                    for amt_100, p_k in items:
                        t_y = p_k / m
                        pv_k = amt_100 * ((-y * t_y).exp())
                        pv += pv_k
                        dp -= t_y * pv_k
                else:
                    for amt_100, p_k in items:
                        t_y = p_k / m
                        denom = Decimal(1) + y * t_y
                        pv_k = amt_100 / denom
                        pv += pv_k
                        dp -= t_y * pv_k / denom
                return pv - target_dirty_100, dp

            if compounding == Compounding.PERIODIC:
                lo = -m * Decimal("0.90")
            elif compounding == Compounding.SIMPLE:
                max_t = max(p_k / m for _, p_k in items)
                lo = -(Decimal("0.90") / max_t) if max_t > Decimal(0) else Decimal("-0.90")
            else:
                lo = Decimal("-0.90")
            hi = Decimal("5.0")

            f_lo, _ = eval_pv_and_deriv(lo)
            while f_lo < Decimal(0):
                lo = (lo - m) / Decimal(2) if compounding == Compounding.PERIODIC else lo * Decimal(2)
                if lo < Decimal("-1000"):
                    raise PricingConvergenceError("Failed to bracket lower yield bound.")
                f_lo, _ = eval_pv_and_deriv(lo)

            f_hi, _ = eval_pv_and_deriv(hi)
            while f_hi > Decimal(0):
                hi *= Decimal(2)
                if hi > Decimal("1000"):
                    raise PricingConvergenceError("Failed to bracket upper yield bound.")
                f_hi, _ = eval_pv_and_deriv(hi)

            y = max(lo + Decimal("1e-6"), min(spec.coupon_rate, hi - Decimal("1e-6")))
            for _ in range(max_iter):
                f_y, df_y = eval_pv_and_deriv(y)
                if abs(f_y) <= tol:
                    return y
                if f_y > Decimal(0):
                    lo = y
                else:
                    hi = y

                cand = y - f_y / df_y if df_y != Decimal(0) else (lo + hi) / Decimal(2)
                if cand <= lo or cand >= hi:
                    cand = (lo + hi) / Decimal(2)
                if abs(cand - y) <= tol:
                    return cand
                y = cand

        raise PricingConvergenceError(f"YTM solver did not converge for {spec.isin}.")

    def price_from_curve(self, *args: Any, **kwargs: Any) -> Any:
        """Explicit Tier 2 rejection gate for discount-curve pricing."""
        raise UnsupportedConventionError("Discount-curve pricing is excluded from Tier 1 scope.")
