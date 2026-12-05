"""CLI entry point for Tier 1 Decimal-only evaluation and reproducible benchmark."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from bond_engine.benchmark import run_benchmark


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="bond-engine",
        description="Yubi Tier 1 50-Digit Decimal Bond Pricing Engine Benchmark & Verification",
    )
    parser.add_argument("--n-bonds", type=int, default=500, help="Number of bonds in quick batch.")
    parser.add_argument("--repetitions", type=int, default=3, help="Benchmark repetitions per worker count.")
    parser.add_argument("--full", action="store_true", help="Include 10,000 and 100,000 bond batch tiers.")
    parser.add_argument("--seed", type=int, default=42, help="Deterministic workload seed.")
    parser.add_argument("--json-out", type=Path, default=None, help="Optional JSON report path.")
    parser.add_argument("--raw-json", action="store_true", help="Output raw JSON only.")
    args = parser.parse_args(argv)

    report = run_benchmark(
        n_bonds=args.n_bonds,
        repetitions=args.repetitions,
        full_suite=args.full,
        seed=args.seed,
        output_json=args.json_out,
    )

    if args.raw_json:
        print(json.dumps(report, indent=2))
        return 0

    env = report["environment"]
    wl = report["workload"]
    res = report["results"]

    console = Console(width=110)
    console.print(
        Panel.fit(
            "[bold cyan]Yubi Tier 1 Bond Pricing Engine (50-Digit Decimal)[/bold cyan]\n"
            f"Python: [bold]{env['python_version']}[/bold] | CPUs: [bold]{env['cpu_count']}[/bold] | "
            f"Seed: [bold]{wl['seed']}[/bold] | Peak Mem: [bold]{res['peak_memory_mib']} MiB[/bold]\n"
            f"Sample ({res['sample_isin']}): Clean/100=[bold]{res['sample_clean_per_100']}[/bold] | "
            f"YTM Round-Trip Err=[bold]{res['sample_ytm_roundtrip_err']}[/bold] | "
            f"Worker Determinism=[bold green]{res['worker_determinism_verified']}[/bold green]",
            title="Reproducible Decimal50 Summary",
        )
    )

    op_tbl = Table(title="Single-Operation Latency (30 Repetitions, Decimal50)")
    op_tbl.add_column("Operation")
    op_tbl.add_column("p50 (ms)", justify="right")
    op_tbl.add_column("p95 (ms)", justify="right")
    op_tbl.add_column("p99 (ms)", justify="right")
    for label, key in (
        ("Single-Bond Pricing", "single_bond_pricing"),
        ("Single-Bond YTM Solve", "single_bond_ytm_solve"),
        ("Schedule Generation (Cold)", "schedule_cold"),
        ("Schedule Generation (Cached)", "schedule_cached"),
    ):
        m = res[key]
        op_tbl.add_row(label, m["p50_ms"], m["p95_ms"], m["p99_ms"])
    console.print(op_tbl)

    for tier_n, tier_workers in res["batch_tiers"].items():
        tbl = Table(title=f"Batch Pricing ({int(tier_n):,} Tier-1 Bonds, Decimal50)")
        tbl.add_column("Workers", justify="right")
        tbl.add_column("p50 (ms)", justify="right")
        tbl.add_column("p95 (ms)", justify="right")
        tbl.add_column("p99 (ms)", justify="right")
        tbl.add_column("Throughput (bonds/sec)", justify="right")
        for w, metrics in tier_workers.items():
            tbl.add_row(
                w,
                metrics["p50_ms"],
                metrics["p95_ms"],
                metrics["p99_ms"],
                f"{metrics['bonds_per_sec_p50']:,}",
            )
        console.print(tbl)

    return 0


if __name__ == "__main__":
    sys.exit(main())
