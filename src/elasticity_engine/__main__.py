"""Standalone sample runner for the independent Decimal50 elasticity_engine package."""

from __future__ import annotations

import json
import sys
from decimal import Decimal

from elasticity_engine.analyzer import compute_arc_elasticity, fit_log_log_ols
from elasticity_engine.models import PriceQuantityPoint


def main() -> int:
    p1 = PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("200"))
    p2 = PriceQuantityPoint(price=Decimal("110"), quantity=Decimal("160"))
    arc = compute_arc_elasticity(p1, p2)

    sample_obs = [
        PriceQuantityPoint(price=Decimal("90"), quantity=Decimal("125")),
        PriceQuantityPoint(price=Decimal("95"), quantity=Decimal("112")),
        PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("100")),
        PriceQuantityPoint(price=Decimal("105"), quantity=Decimal("91")),
        PriceQuantityPoint(price=Decimal("110"), quantity=Decimal("82")),
        PriceQuantityPoint(price=Decimal("115"), quantity=Decimal("75")),
    ]
    ols = fit_log_log_ols(sample_obs)

    output = {
        "arc_elasticity_midpoint": str(round(arc.arc_elasticity, 6)),
        "log_log_ols": {
            "elasticity": str(round(ols.elasticity, 6)),
            "standard_error": str(round(ols.standard_error, 6)),
            "r_squared": str(round(ols.r_squared, 6)),
            "sample_size": ols.sample_size,
            "ci_95": [str(round(ols.ci_lower, 6)), str(round(ols.ci_upper, 6))],
            "classification": ols.classification.value,
        },
    }
    print(json.dumps(output, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
