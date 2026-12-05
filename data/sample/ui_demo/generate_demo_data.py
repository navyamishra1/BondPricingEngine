"""Deterministic seeded generator for BondIQ synthetic demonstration datasets (seed=42)."""

from __future__ import annotations

import csv
import json
from pathlib import Path
import random

OUT_DIR = Path(__file__).resolve().parent


def generate_all(seed: int = 42) -> None:
    rng = random.Random(seed)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Pricing Workbench synthetic example (clearly labelled)
    bond_demo = {
        "label": "Synthetic demonstration data",
        "seed": seed,
        "term_sheet": {
            "isin": "SYNTH_IN002035",
            "bond_type": "FIXED_BULLET",
            "currency": "INR",
            "face_value": "100000",
            "coupon_rate": "7.25",
            "coupon_rate_unit": "PERCENT",
            "frequency": 2,
            "day_count": "ACT/ACT_ICMA",
            "issue_date": "2025-01-15",
            "maturity_date": "2035-01-15",
            "end_of_month": True,
        },
        "settlement": {
            "mode": "EXPLICIT",
            "settlement_date": "2025-04-15",
            "business_day_convention": "MODIFIED_FOLLOWING",
            "calendar_mode": "WEEKEND",
        },
        "quote": {
            "quote_type": "YIELD",
            "value": "6.80",
            "yield_unit": "PERCENT",
            "compounding": "PERIODIC",
        },
    }
    (OUT_DIR / "pricing_demo.json").write_text(json.dumps(bond_demo, indent=2), encoding="utf-8")

    # 2. Elasticity Lab synthetic demonstration datasets (ELASTIC, INELASTIC, INCONCLUSIVE)
    elastic_rows = [
        ("90.00", "128.50"),
        ("94.00", "117.20"),
        ("98.00", "107.40"),
        ("102.00", "98.80"),
        ("106.00", "91.10"),
        ("110.00", "84.30"),
        ("114.00", "78.10"),
    ]
    with (OUT_DIR / "elasticity_elastic.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["price", "quantity"])
        w.writerows(elastic_rows)

    inelastic_rows = [
        ("85.00", "106.20"),
        ("92.00", "103.10"),
        ("100.00", "100.00"),
        ("108.00", "97.20"),
        ("115.00", "94.80"),
    ]
    with (OUT_DIR / "elasticity_inelastic.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["price", "quantity"])
        w.writerows(inelastic_rows)

    # 3. Portfolio synthetic batch CSV (18 valid Tier-1 rows + 2 explicit invalid rows)
    batch_path = OUT_DIR / "portfolio_demo.csv"
    dcs = ["ACT/ACT_ICMA", "30/360_US", "30/360_BOND_BASIS", "30E/360", "ACT/365F", "ACT/360"]
    with batch_path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(
            [
                "isin",
                "bond_type",
                "currency",
                "face_value",
                "coupon_rate",
                "coupon_rate_unit",
                "frequency",
                "day_count",
                "issue_date",
                "maturity_date",
                "settlement_date",
                "business_day_convention",
                "quote_type",
                "quote_value",
                "yield_unit",
                "compounding",
                "stub_rule",
            ]
        )
        for i in range(18):
            yr = 2027 + (i % 8)
            cpn = f"{(500 + rng.randint(0, 350)) / 100:.2f}"
            ytm = f"{(480 + rng.randint(0, 380)) / 100:.2f}"
            w.writerow(
                [
                    f"SYNTH_PF_{i + 1:03d}",
                    "FIXED_BULLET",
                    "INR",
                    "1000",
                    cpn,
                    "PERCENT",
                    "2",
                    dcs[i % len(dcs)],
                    "2025-01-15",
                    f"{yr}-01-15",
                    "2025-04-15",
                    "MODIFIED_FOLLOWING",
                    "YIELD",
                    ytm,
                    "PERCENT",
                    "PERIODIC",
                    "",
                ]
            )
        # Two invalid rows (one stub rule Tier 2 rejection, one maturity before issue)
        w.writerow(
            [
                "SYNTH_ERR_STUB",
                "FIXED_BULLET",
                "INR",
                "1000",
                "7.00",
                "PERCENT",
                "2",
                "ACT/ACT_ICMA",
                "2025-01-15",
                "2030-01-15",
                "2025-04-15",
                "MODIFIED_FOLLOWING",
                "YIELD",
                "6.80",
                "PERCENT",
                "PERIODIC",
                "SHORT_FIRST",
            ]
        )
        w.writerow(
            [
                "SYNTH_ERR_DATE",
                "FIXED_BULLET",
                "INR",
                "1000",
                "7.00",
                "PERCENT",
                "2",
                "ACT/ACT_ICMA",
                "2030-01-15",
                "2025-01-15",
                "2025-04-15",
                "MODIFIED_FOLLOWING",
                "YIELD",
                "6.80",
                "PERCENT",
                "PERIODIC",
                "",
            ]
        )


if __name__ == "__main__":
    generate_all()
