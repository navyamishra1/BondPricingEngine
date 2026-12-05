"""Deterministic Decimal-only batch pricing supporting 1, 2, or 4+ workers."""

from __future__ import annotations

import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from decimal import Decimal
from typing import Sequence

from bond_engine.calendars import HolidayCalendar
from bond_engine.pricer import ExactDecimalPricer, PricingResult
from bond_engine.types import BondSpec, Compounding


def _price_chunk(
    args: tuple[
        list[BondSpec],
        date,
        list[Decimal],
        Compounding,
        HolidayCalendar | None,
    ],
) -> list[PricingResult]:
    specs, settle, yields, compounding, custom_cal = args
    pricer = ExactDecimalPricer()
    return [
        pricer.price_from_yield(
            spec,
            settle,
            ytm,
            compounding=compounding,
            custom_calendar=custom_cal,
        )
        for spec, ytm in zip(specs, yields, strict=True)
    ]


def price_batch_decimal(
    specs: Sequence[BondSpec],
    settlement_date: date,
    yields: Sequence[Decimal | int | str],
    *,
    workers: int = 1,
    compounding: Compounding = Compounding.PERIODIC,
    custom_calendar: HolidayCalendar | None = None,
) -> tuple[PricingResult, ...]:
    """Price a portfolio of Tier 1 bonds deterministically in 50-digit Decimal.

    Guarantees bit-identical results regardless of `workers` (1, 2, 4, ...).
    """
    if workers < 1:
        raise ValueError(f"workers must be >= 1, got {workers}.")
    if len(specs) != len(yields):
        raise ValueError(f"Length mismatch: {len(specs)} specs vs {len(yields)} yields.")
    if not specs:
        return ()

    pricer = ExactDecimalPricer()
    if workers == 1 or len(specs) < workers:
        return tuple(
            pricer.price_from_yield(
                spec,
                settlement_date,
                ytm,
                compounding=compounding,
                custom_calendar=custom_calendar,
            )
            for spec, ytm in zip(specs, yields, strict=True)
        )

    # Split deterministically into `workers` contiguous slices and reassemble in exact order
    spec_list = list(specs)
    ytm_list = [y if isinstance(y, Decimal) else Decimal(y) for y in yields]
    n = len(spec_list)
    chunk_size = (n + workers - 1) // workers
    tasks = [
        (
            spec_list[i : i + chunk_size],
            settlement_date,
            ytm_list[i : i + chunk_size],
            compounding,
            custom_calendar,
        )
        for i in range(0, n, chunk_size)
    ]

    results: list[PricingResult] = []
    ctx = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(max_workers=workers, mp_context=ctx) as pool:
        for chunk_res in pool.map(_price_chunk, tasks):
            results.extend(chunk_res)
    return tuple(results)
