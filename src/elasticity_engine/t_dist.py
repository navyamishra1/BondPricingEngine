"""Exact 50-digit Decimal Student's-t critical values (zero float/scipy)."""

from __future__ import annotations

from decimal import Decimal, localcontext
from functools import lru_cache

PRECISION_DIGITS = 50


@lru_cache(maxsize=1)
def _decimal_pi() -> Decimal:
    """Compute pi to 50 digits using Machin's arctan series (cached)."""
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS + 10

        def arctan_inv(inv_x: int) -> Decimal:
            x2 = Decimal(inv_x * inv_x)
            term = Decimal(1) / Decimal(inv_x)
            total = term
            k = 1
            while True:
                term /= -x2
                add = term / Decimal(2 * k + 1)
                if add == 0:
                    break
                total += add
                k += 1
            return total

        pi_val = Decimal(4) * (Decimal(4) * arctan_inv(5) - arctan_inv(239))
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        return +pi_val


@lru_cache(maxsize=256)
def _beta_half_integer(nu: int) -> Decimal:
    """Exact Beta(nu / 2, 1 / 2) for positive integer degrees of freedom `nu`."""
    pi_val = _decimal_pi()
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS + 5
        if nu % 2 == 0:
            k = nu // 2
            num = Decimal(1)
            for j in range(1, k):
                num *= Decimal(j)
            num *= Decimal(2) ** k
            den = Decimal(1)
            for j in range(1, 2 * k, 2):
                den *= Decimal(j)
            return num / den

        k = (nu - 1) // 2
        num = Decimal(1)
        for j in range(1, 2 * k, 2):
            num *= Decimal(j)
        den = Decimal(2) ** k
        for j in range(1, k + 1):
            den *= Decimal(j)
        return (num / den) * pi_val


def _incomplete_beta_cf(a: Decimal, b: Decimal, x: Decimal) -> Decimal:
    """Lentz's continued fraction for regularized incomplete beta I_x(a, b)."""
    tiny = Decimal("1e-45")
    eps = Decimal("1e-34")
    qab = a + b
    qap = a + Decimal(1)
    qam = a - Decimal(1)
    c = Decimal(1)
    d = Decimal(1) - qab * x / qap
    if abs(d) < tiny:
        d = tiny
    d = Decimal(1) / d
    h = d

    for m in range(1, 200):
        m_dec = Decimal(m)
        m2 = Decimal(2 * m)
        aa = m_dec * (b - m_dec) * x / ((qam + m2) * (a + m2))
        d = Decimal(1) + aa * d
        if abs(d) < tiny:
            d = tiny
        c = Decimal(1) + aa / c
        if abs(c) < tiny:
            c = tiny
        d = Decimal(1) / d
        h *= d * c

        aa = -(a + m_dec) * (qab + m_dec) * x / ((a + m2) * (qap + m2))
        d = Decimal(1) + aa * d
        if abs(d) < tiny:
            d = tiny
        c = Decimal(1) + aa / c
        if abs(c) < tiny:
            c = tiny
        d = Decimal(1) / d
        delta = d * c
        h *= delta
        if abs(delta - Decimal(1)) < eps:
            break
    return h


def regularized_incomplete_beta(nu: int, x: Decimal) -> Decimal:
    """Compute I_x(nu / 2, 1 / 2) in 50-digit Decimal."""
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS + 5
        a = Decimal(nu) / Decimal(2)
        b = Decimal("0.5")
        if x <= Decimal(0):
            return Decimal(0)
        if x >= Decimal(1):
            return Decimal(1)
        beta_ab = _beta_half_integer(nu)
        bt = (x**a) * ((Decimal(1) - x) ** b) / beta_ab
        if x < (a + Decimal(1)) / (a + b + Decimal(2)):
            return bt * _incomplete_beta_cf(a, b, x) / a
        return Decimal(1) - bt * _incomplete_beta_cf(b, a, Decimal(1) - x) / b


def _student_t_two_tail_deriv(nu: int, t: Decimal) -> Decimal:
    """d/dt [I_{nu/(nu+t^2)}(nu/2, 1/2)] = -2 * f_t(t)."""
    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS + 5
        nu_dec = Decimal(nu)
        beta_ab = _beta_half_integer(nu)
        coeff = Decimal(2) / (nu_dec.sqrt() * beta_ab)
        power = -(nu_dec + Decimal(1)) / Decimal(2)
        return -coeff * ((Decimal(1) + (t * t) / nu_dec) ** power)


@lru_cache(maxsize=256)
def student_t_critical_95(df: int) -> Decimal:
    """Compute two-sided 95% Student's-t critical value t_{0.975, df} in 50-digit Decimal."""
    if df < 1:
        raise ValueError(f"Degrees of freedom must be >= 1, got {df}.")

    with localcontext() as ctx:
        ctx.prec = PRECISION_DIGITS
        nu_dec = Decimal(df)
        target_ix = Decimal("0.05")
        lo = Decimal("1.5")
        hi = Decimal("15.0")
        t = Decimal("2.0") if df > 3 else Decimal("4.0")

        for _ in range(40):
            x = nu_dec / (nu_dec + t * t)
            f_val = regularized_incomplete_beta(df, x) - target_ix
            if abs(f_val) < Decimal("1e-30"):
                return t
            if f_val > Decimal(0):
                lo = t
            else:
                hi = t

            df_dt = _student_t_two_tail_deriv(df, t)
            cand = t - f_val / df_dt if df_dt != Decimal(0) else (lo + hi) / Decimal(2)
            if cand <= lo or cand >= hi:
                cand = (lo + hi) / Decimal(2)
            if abs(cand - t) < Decimal("1e-30"):
                return cand
            t = cand
        return (lo + hi) / Decimal(2)
