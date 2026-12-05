"""50-digit Decimal midpoint arc elasticity and constant-elasticity log-log OLS."""

from __future__ import annotations

from decimal import Decimal, localcontext
from typing import Sequence

from elasticity_engine.models import (
    ArcElasticityResult,
    ElasticityClassification,
    ElasticityValidationError,
    LogLogOLSResult,
    PriceQuantityPoint,
)
from elasticity_engine.t_dist import PRECISION_DIGITS, student_t_critical_95

_ONE = Decimal(1)
_NEG_ONE = Decimal(-1)
_TWO = Decimal(2)


def compute_arc_elasticity(
    p1: PriceQuantityPoint,
    p2: PriceQuantityPoint,
) -> ArcElasticityResult:
    """Compute midpoint arc elasticity between two strictly positive (P, Q) points.

    Arc estimates are never classified per specification.
    """
    if p1.price == p2.price:
        raise ElasticityValidationError("p1.price and p2.price cannot be equal for arc elasticity.")

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        mid_q = (p1.quantity + p2.quantity) / _TWO
        mid_p = (p1.price + p2.price) / _TWO
        pct_q = (p2.quantity - p1.quantity) / mid_q
        pct_p = (p2.price - p1.price) / mid_p
        eps_arc = pct_q / pct_p

    return ArcElasticityResult(point_1=p1, point_2=p2, arc_elasticity=eps_arc)


def classify_elasticity_ci(ci_lower: Decimal, ci_upper: Decimal) -> ElasticityClassification:
    """Classify log-log OLS elasticity strictly via 95% CI and |e| = 1 threshold.

    ELASTIC: ci_upper < -1 or ci_lower > 1
    INELASTIC: ci_lower > -1 and ci_upper < 1
    Otherwise: INCONCLUSIVE
    """
    if ci_upper < _NEG_ONE or ci_lower > _ONE:
        return ElasticityClassification.ELASTIC
    if ci_lower > _NEG_ONE and ci_upper < _ONE:
        return ElasticityClassification.INELASTIC
    return ElasticityClassification.INCONCLUSIVE


def fit_log_log_ols(observations: Sequence[PriceQuantityPoint]) -> LogLogOLSResult:
    """Estimate constant-elasticity model ln(Q) = a + e * ln(P) in 50-digit Decimal."""
    n = len(observations)
    if n < 3:
        raise ElasticityValidationError(
            f"Log-log OLS with 95% CI requires at least 3 observations (df >= 1), got {n}."
        )

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        n_dec = Decimal(n)
        xs = [pt.price.ln() for pt in observations]
        ys = [pt.quantity.ln() for pt in observations]

        x_bar = sum(xs, Decimal(0)) / n_dec
        y_bar = sum(ys, Decimal(0)) / n_dec

        if all(pt.price == observations[0].price for pt in observations):
            raise ElasticityValidationError(
                "Observed prices have zero variance; cannot identify slope in log-log OLS."
            )
        s_xx = sum(((x - x_bar) * (x - x_bar) for x in xs), Decimal(0))
        if s_xx <= Decimal("1e-42"):
            raise ElasticityValidationError(
                "Observed prices have zero variance; cannot identify slope in log-log OLS."
            )

        s_xy = sum(((x - x_bar) * (y - y_bar) for x, y in zip(xs, ys)), Decimal(0))
        s_yy = sum(((y - y_bar) * (y - y_bar) for y in ys), Decimal(0))

        slope = s_xy / s_xx
        intercept = y_bar - slope * x_bar

        ssr = sum(
            ((y - (intercept + slope * x)) ** 2 for x, y in zip(xs, ys)),
            Decimal(0),
        )
        # Guard tiny negative rounding artifact on exact collinearity
        if ssr < Decimal(0):
            ssr = Decimal(0)

        df = n - 2
        se = (ssr / (Decimal(df) * s_xx)).sqrt()
        if s_yy == Decimal(0):
            r_sq = Decimal(1) if ssr == Decimal(0) else Decimal(0)
        else:
            r_sq = Decimal(1) - (ssr / s_yy)

        t_crit = student_t_critical_95(df)
        margin = t_crit * se
        ci_lo = slope - margin
        ci_hi = slope + margin
        classification = classify_elasticity_ci(ci_lo, ci_hi)

    return LogLogOLSResult(
        elasticity=slope,
        intercept=intercept,
        standard_error=se,
        r_squared=r_sq,
        sample_size=n,
        degrees_of_freedom=df,
        t_critical_95=t_crit,
        ci_lower=ci_lo,
        ci_upper=ci_hi,
        classification=classification,
    )
