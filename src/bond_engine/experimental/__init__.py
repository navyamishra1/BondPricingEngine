"""Quarantined Tier 2 experimental namespace (excluded from verified Tier 1 API)."""

from bond_engine.types import UnsupportedConventionError


def require_tier2_enabled(feature: str) -> None:
    """Reject quarantined Tier 2 features until implemented and verified in Decimal50."""
    raise UnsupportedConventionError(
        f"Experimental Tier 2 feature '{feature}' is quarantined and not verified in Tier 1."
    )
