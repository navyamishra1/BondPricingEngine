"""Tests for independent Decimal50 elasticity_engine: arc elasticity, log-log OLS, and CI classification."""

from __future__ import annotations

from decimal import Decimal, localcontext
from typing import Any

import pytest
from pydantic import ValidationError

from elasticity_engine import (
    ArcElasticityResult,
    ElasticityClassification,
    ElasticityValidationError,
    PriceQuantityPoint,
    classify_elasticity_ci,
    compute_arc_elasticity,
    fit_log_log_ols,
)


def test_arc_elasticity_midpoint_and_unclassified() -> None:
    p1 = PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("200"))
    p2 = PriceQuantityPoint(price=Decimal("110"), quantity=Decimal("160"))

    res = compute_arc_elasticity(p1, p2)
    assert isinstance(res, ArcElasticityResult)
    # Arc estimates MUST never be classified
    assert not hasattr(res, "classification")

    # Hand-derived: %dQ = -40 / 180 = -2/9; %dP = 10 / 105 = 2/21 => (-2/9)/(2/21) = -21/9 = -7/3
    with localcontext() as ctx:
        ctx.prec = 50
        expected = Decimal(-7) / Decimal(3)
        assert abs(res.arc_elasticity - expected) < Decimal("1e-45")

    # Symmetry
    res_rev = compute_arc_elasticity(p2, p1)
    assert abs(res_rev.arc_elasticity - res.arc_elasticity) < Decimal("1e-45")

    # Equal price rejected
    with pytest.raises(ElasticityValidationError):
        compute_arc_elasticity(p1, PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("180")))


def test_log_log_ols_exact_recovery_and_noisy_statistics() -> None:
    # Exact isoelastic data: Q = 10000 * P^(-2.5)
    with localcontext() as ctx:
        ctx.prec = 50
        pts = [
            PriceQuantityPoint(
                price=Decimal(p),
                quantity=Decimal("10000") * (Decimal(p) ** Decimal("-2.5")),
            )
            for p in (80, 90, 100, 110, 120)
        ]
        ols = fit_log_log_ols(pts)
        assert ols.sample_size == 5
        assert ols.degrees_of_freedom == 3
        assert abs(ols.elasticity - Decimal("-2.5")) < Decimal("1e-40")
        assert abs(ols.r_squared - Decimal("1")) < Decimal("1e-40")
        assert ols.standard_error < Decimal("1e-20")
        assert ols.classification == ElasticityClassification.ELASTIC

    # Noisy elastic sample (slope around -2.0)
    noisy_elastic = [
        PriceQuantityPoint(price=Decimal("90"), quantity=Decimal("125")),
        PriceQuantityPoint(price=Decimal("95"), quantity=Decimal("112")),
        PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("100")),
        PriceQuantityPoint(price=Decimal("105"), quantity=Decimal("91")),
        PriceQuantityPoint(price=Decimal("110"), quantity=Decimal("82")),
        PriceQuantityPoint(price=Decimal("115"), quantity=Decimal("75")),
    ]
    res_el = fit_log_log_ols(noisy_elastic)
    assert res_el.sample_size == 6
    assert res_el.standard_error > Decimal(0)
    assert Decimal("0.9") < res_el.r_squared <= Decimal(1)
    assert res_el.ci_upper < Decimal("-1")
    assert res_el.classification == ElasticityClassification.ELASTIC

    # Noisy inelastic sample (slope around -0.35)
    noisy_inelastic = [
        PriceQuantityPoint(price=Decimal("80"), quantity=Decimal("108.5")),
        PriceQuantityPoint(price=Decimal("90"), quantity=Decimal("104.0")),
        PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("100.0")),
        PriceQuantityPoint(price=Decimal("110"), quantity=Decimal("96.5")),
        PriceQuantityPoint(price=Decimal("120"), quantity=Decimal("93.5")),
    ]
    res_in = fit_log_log_ols(noisy_inelastic)
    assert res_in.ci_lower > Decimal("-1") and res_in.ci_upper < Decimal("1")
    assert res_in.classification == ElasticityClassification.INELASTIC


def test_classification_ci_boundaries_and_invalid_inputs() -> None:
    # Exact CI classification boundary specification
    assert classify_elasticity_ci(Decimal("-2.5"), Decimal("-1.01")) == ElasticityClassification.ELASTIC
    assert classify_elasticity_ci(Decimal("1.01"), Decimal("2.5")) == ElasticityClassification.ELASTIC
    assert classify_elasticity_ci(Decimal("-0.99"), Decimal("0.99")) == ElasticityClassification.INELASTIC
    # Straddling or exact boundary (-1 or +1) MUST be INCONCLUSIVE
    assert classify_elasticity_ci(Decimal("-1.5"), Decimal("-1.0")) == ElasticityClassification.INCONCLUSIVE
    assert classify_elasticity_ci(Decimal("-1.2"), Decimal("-0.8")) == ElasticityClassification.INCONCLUSIVE
    assert classify_elasticity_ci(Decimal("-0.5"), Decimal("1.0")) == ElasticityClassification.INCONCLUSIVE
    assert classify_elasticity_ci(Decimal("-1.1"), Decimal("1.1")) == ElasticityClassification.INCONCLUSIVE

    # Reject binary floats and non-positive values
    bad_price: Any = 100.0
    with pytest.raises((ValidationError, TypeError)):
        PriceQuantityPoint(price=bad_price, quantity=Decimal("10"))
    with pytest.raises(ElasticityValidationError):
        PriceQuantityPoint(price=Decimal("0"), quantity=Decimal("10"))
    with pytest.raises(ElasticityValidationError):
        PriceQuantityPoint(price=Decimal("10"), quantity=Decimal("-5"))

    # Require >= 3 observations and non-zero price variance
    p_a = PriceQuantityPoint(price=Decimal("100"), quantity=Decimal("50"))
    p_b = PriceQuantityPoint(price=Decimal("105"), quantity=Decimal("45"))
    with pytest.raises(ElasticityValidationError):
        fit_log_log_ols([p_a, p_b])
    with pytest.raises(ElasticityValidationError):
        fit_log_log_ols([p_a, p_a, p_a])


def test_elasticity_cli_entrypoint() -> None:
    from elasticity_engine.__main__ import main

    assert main() == 0
