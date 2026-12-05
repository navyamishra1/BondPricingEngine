"""Reproducible Tier 1 50-digit Decimal benchmark harness."""

from __future__ import annotations

import argparse
import importlib.metadata as importlib_meta
import json
import os
import platform
import random
import subprocess
import sys
import time
import tracemalloc
from datetime import date
from decimal import Decimal, localcontext
from pathlib import Path
from typing import Any

from bond_engine.batch import price_batch_decimal
from bond_engine.pricer import ExactDecimalPricer
from bond_engine.schedule import clear_schedule_cache, generate_schedule, generate_schedule_cached
from bond_engine.types import (
    PRECISION_DIGITS,
    BondSpec,
    BusinessDayConvention,
    DayCountConvention,
    Frequency,
    Tier1BondType,
)


def _git_commit_sha() -> str:
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return out or "uncommitted"
    except Exception:
        return "uncommitted"


def _installed_dependencies() -> dict[str, str]:
    pkgs = ("pydantic", "rich", "mpmath", "QuantLib", "import-linter", "mypy", "ruff", "pytest")
    versions: dict[str, str] = {}
    for pkg in pkgs:
        try:
            versions[pkg] = importlib_meta.version(pkg)
        except importlib_meta.PackageNotFoundError:
            versions[pkg] = "not_installed"
    return versions


def _latency_percentiles_ms(ns_samples: list[int]) -> dict[str, str]:
    ordered = sorted(ns_samples)
    n = len(ordered)

    def pct(p: int) -> Decimal:
        idx = min(n - 1, (p * (n - 1)) // 100)
        return (Decimal(ordered[idx]) / Decimal("1000000")).quantize(Decimal("0.0001"))

    return {
        "p50_ms": str(pct(50)),
        "p95_ms": str(pct(95)),
        "p99_ms": str(pct(99)),
    }


def build_tier1_workload(size: int, seed: int = 42) -> tuple[list[BondSpec], list[Decimal], date]:
    """Generate a deterministic seeded Tier 1 workload of fixed-bullet and zero-coupon bonds."""
    rng = random.Random(seed)
    val_date = date(2025, 12, 22)
    conventions = (
        DayCountConvention.ACT_ACT_ICMA,
        DayCountConvention.THIRTY_360_US,
        DayCountConvention.THIRTY_360_BOND_BASIS,
        DayCountConvention.THIRTY_E_360,
        DayCountConvention.THIRTY_E_360_ISDA,
        DayCountConvention.ACT_360,
        DayCountConvention.ACT_365F,
        DayCountConvention.ACT_ACT_ISDA,
    )
    specs: list[BondSpec] = []
    yields: list[Decimal] = []
    for idx in range(size):
        dc = conventions[idx % len(conventions)]
        is_zero = idx % 6 == 5
        years = rng.randint(2, 15)
        mat = date(2025 + years, 12, 15)
        if is_zero:
            specs.append(
                BondSpec(
                    isin=f"T1ZERO{idx:06d}",
                    issue_date=date(2025, 12, 15),
                    maturity_date=mat,
                    coupon_rate=Decimal("0"),
                    frequency=Frequency.ZERO,
                    day_count=dc,
                    business_day_convention=BusinessDayConvention.MODIFIED_FOLLOWING,
                    bond_type=Tier1BondType.ZERO_COUPON,
                )
            )
        else:
            cpn_bps = rng.randint(400, 950)
            cpn = Decimal(cpn_bps) / Decimal(10_000)
            specs.append(
                BondSpec(
                    isin=f"T1FIXD{idx:06d}",
                    issue_date=date(2025, 12, 15),
                    maturity_date=mat,
                    coupon_rate=cpn,
                    frequency=Frequency.SEMI_ANNUAL,
                    day_count=dc,
                    business_day_convention=BusinessDayConvention.MODIFIED_FOLLOWING,
                    bond_type=Tier1BondType.FIXED_BULLET,
                )
            )
        y_bps = rng.randint(350, 1050)
        yields.append(Decimal(y_bps) / Decimal(10_000))
    return specs, yields, val_date


def _run_batch_tier(
    specs: list[BondSpec],
    yields: list[Decimal],
    val_date: date,
    repetitions: int,
    worker_counts: tuple[int, ...] = (1, 2, 4),
) -> dict[str, Any]:
    n_bonds = len(specs)
    out: dict[str, Any] = {}
    baseline = None

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        n_dec = Decimal(n_bonds)
        billion = Decimal("1000000000")

        for w in worker_counts:
            samples_ns: list[int] = []
            last_res = None
            for _ in range(repetitions):
                t0 = time.perf_counter_ns()
                last_res = price_batch_decimal(specs, val_date, yields, workers=w)
                samples_ns.append(time.perf_counter_ns() - t0)
            assert last_res is not None
            if baseline is None:
                baseline = last_res
            elif last_res != baseline:
                raise AssertionError(f"Non-deterministic batch mismatch at workers={w}.")

            med_ns = sorted(samples_ns)[len(samples_ns) // 2]
            med_sec = Decimal(med_ns) / billion
            pcts = _latency_percentiles_ms(samples_ns)
            out[str(w)] = {
                **pcts,
                "repetitions": repetitions,
                "bonds_per_sec_p50": int(n_dec / med_sec),
            }
    return out


def run_benchmark(
    n_bonds: int = 500,
    repetitions: int = 3,
    *,
    full_suite: bool = False,
    seed: int = 42,
    output_json: Path | None = None,
) -> dict[str, Any]:
    """Run reproducible 50-digit Decimal benchmark and optionally persist JSON."""
    pricer = ExactDecimalPricer()

    # 1. Single-bond pricing, YTM solving, and cold vs cached schedule (>= 30 reps)
    single_reps = 30
    specs_small, yields_small, val_date = build_tier1_workload(max(n_bonds, 100), seed=seed)
    single_spec = specs_small[0]
    single_ytm = yields_small[0]
    single_res = pricer.price_from_yield(single_spec, val_date, single_ytm)
    roundtrip_ytm = pricer.yield_from_price(single_spec, val_date, single_res.clean_price_per_100)
    roundtrip_err = abs(roundtrip_ytm - single_ytm)

    single_price_ns: list[int] = []
    single_ytm_ns: list[int] = []
    sched_cold_ns: list[int] = []
    sched_cached_ns: list[int] = []

    for idx in range(single_reps):
        sp = specs_small[idx % len(specs_small)]
        yt = yields_small[idx % len(yields_small)]

        t0 = time.perf_counter_ns()
        pr = pricer.price_from_yield(sp, val_date, yt)
        single_price_ns.append(time.perf_counter_ns() - t0)

        t1 = time.perf_counter_ns()
        _ = pricer.yield_from_price(sp, val_date, pr.clean_price_per_100)
        single_ytm_ns.append(time.perf_counter_ns() - t1)

        clear_schedule_cache()
        t2 = time.perf_counter_ns()
        _ = generate_schedule(sp)
        sched_cold_ns.append(time.perf_counter_ns() - t2)

        _ = generate_schedule_cached(sp)  # warm entry
        t3 = time.perf_counter_ns()
        _ = generate_schedule_cached(sp)
        sched_cached_ns.append(time.perf_counter_ns() - t3)

    # 2. Quick batch (default n_bonds=500) + optional full 10k and 100k batch tiers
    quick_specs = specs_small[:n_bonds]
    quick_yields = yields_small[:n_bonds]
    quick_workers = _run_batch_tier(quick_specs, quick_yields, val_date, repetitions=repetitions)

    batch_tiers: dict[str, Any] = {
        str(n_bonds): quick_workers,
    }

    if full_suite:
        print("[benchmark] running 10,000-bond tier...", file=sys.stderr, flush=True)
        specs_10k, yields_10k, _ = build_tier1_workload(10_000, seed=seed)
        batch_tiers["10000"] = _run_batch_tier(specs_10k, yields_10k, val_date, repetitions=3)

        print("[benchmark] running 100,000-bond tier...", file=sys.stderr, flush=True)
        specs_100k, yields_100k, _ = build_tier1_workload(100_000, seed=seed)
        batch_tiers["100000"] = _run_batch_tier(specs_100k, yields_100k, val_date, repetitions=1)

    # Measure peak memory in an isolated tracemalloc pass so timing loops suffer zero tracing overhead
    tracemalloc.start()
    mem_specs, mem_yields, _ = build_tier1_workload(10_000 if full_suite else n_bonds, seed=seed)
    _ = price_batch_decimal(mem_specs, val_date, mem_yields, workers=1)
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        peak_mib = (Decimal(peak_bytes) / Decimal(1024 * 1024)).quantize(Decimal("0.01"))

    report: dict[str, Any] = {
        "environment": {
            "python_version": platform.python_version(),
            "platform": platform.platform(),
            "processor": platform.processor() or "unknown",
            "cpu_count": os.cpu_count(),
            "decimal_precision_digits": PRECISION_DIGITS,
            "git_commit_sha": _git_commit_sha(),
            "dependencies": _installed_dependencies(),
        },
        "workload": {
            "seed": seed,
            "valuation_date": val_date.isoformat(),
            "bond_types": ["FIXED_BULLET", "ZERO_COUPON"],
            "single_op_repetitions": single_reps,
            "quick_batch_n_bonds": n_bonds,
            "quick_batch_repetitions": repetitions,
            "full_suite": full_suite,
        },
        "results": {
            "sample_isin": single_spec.isin,
            "sample_clean_per_100": str(single_res.clean_price_per_100.amount.quantize(Decimal("0.000001"))),
            "sample_ytm_roundtrip_err": f"{roundtrip_err:.2e}",
            "single_bond_pricing": _latency_percentiles_ms(single_price_ns),
            "single_bond_ytm_solve": _latency_percentiles_ms(single_ytm_ns),
            "schedule_cold": _latency_percentiles_ms(sched_cold_ns),
            "schedule_cached": _latency_percentiles_ms(sched_cached_ns),
            "workers": quick_workers,
            "batch_tiers": batch_tiers,
            "worker_determinism_verified": True,
            "peak_memory_bytes": peak_bytes,
            "peak_memory_mib": str(peak_mib),
        },
    }

    if output_json is not None:
        output_json.parent.mkdir(parents=True, exist_ok=True)
        output_json.write_text(json.dumps(report, indent=2), encoding="utf-8")

    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Decimal50 Tier 1 Benchmark Runner")
    parser.add_argument("--n-bonds", type=int, default=500)
    parser.add_argument("--repetitions", type=int, default=3)
    parser.add_argument("--full", action="store_true", help="Run 10k and 100k bond batch tiers.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    rep = run_benchmark(
        n_bonds=args.n_bonds,
        repetitions=args.repetitions,
        full_suite=args.full,
        seed=args.seed,
        output_json=args.out,
    )
    print(json.dumps(rep, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
