# Mathematical Derivations & Conventions

All financial arithmetic executes inside explicit `decimal.localcontext()` blocks with `prec = 50`.

---

## 1. Day-Count Fractions (`bond_engine.day_count`)
Given accrual interval $[d_1, d_2)$ with $d_1 = (y_1, m_1, \delta_1)$ and $d_2 = (y_2, m_2, \delta_2)$:

1. **`ACT/360`**: $\tau = \frac{d_2 - d_1}{360}$.
2. **`ACT/365F`**: $\tau = \frac{d_2 - d_1}{365}$.
3. **`ACT/ACT_ISDA`**: Splits across calendar years: $\tau = \sum_{y=y_1}^{y_2} \frac{\text{days}_y}{\text{YearDays}(y)}$, where $\text{YearDays}(y) = 366$ if Gregorian leap year (including century rule) else $365$.
4. **`ACT/ACT_ICMA`**: For regular reference period $[r_1, r_2]$ and frequency $m \in \{1, 2, 4, 12\}$:
   $$\tau = \frac{d_2 - d_1}{m \cdot (r_2 - r_1)}.$$
5. **`30/360_US` (SIA/NASD)**: If $d_1$ is last day of February, set $\delta_1 = 30$ (and if $d_2$ is also last day of Feb, set $\delta_2 = 30$). Then if $\delta_1 = 31$, $\delta_1 \leftarrow 30$; if $\delta_2 = 31$ and $\delta_1 \in \{30, 31\}$, $\delta_2 \leftarrow 30$.
6. **`30/360_BOND_BASIS` (ISDA 2006 §4.16(f))**: No February EOM adjustment. Only: if $\delta_1 = 31$, $\delta_1 \leftarrow 30$; if $\delta_2 = 31$ and $\delta_1 = 30$, $\delta_2 \leftarrow 30$.
7. **`30E/360` (Eurobond / ICMA)**: If $\delta_1 = 31$, $\delta_1 \leftarrow 30$; if $\delta_2 = 31$, $\delta_2 \leftarrow 30$.
8. **`30E/360_ISDA`**: If $\delta_1 = 31$ or $d_1$ is last day of Feb, $\delta_1 \leftarrow 30$; if $\delta_2 = 31$ or ($d_2$ is last day of Feb and not termination date), $\delta_2 \leftarrow 30$.

For all four 30/360 variants: $\tau = \frac{360(y_2 - y_1) + 30(m_2 - m_1) + (\delta_2 - \delta_1)}{360}$.

---

## 2. Bond Valuation, Accrued Interest & Sensitivities (`bond_engine.pricer`)
Let remaining cash flows per 100 face be $CF_k$ at cumulative coupon-period exponent $p_k = m \cdot \text{DCF}_{\text{rem}} + \sum_{j=2}^{k} m \cdot \text{DCF}_j$ ($t_k = p_k / m$ years):
- **Accrued Interest (per 100):** $AI = 100 \cdot c \cdot \text{DCF}(d_{\text{accrual\_start}}, d_{\text{settle}})$.
- **Periodic Compounding ($y > -m$):**
  $$P_{\text{dirty}}(y) = \sum_{k} CF_k \left(1 + \frac{y}{m}\right)^{-p_k}, \qquad P_{\text{clean}} = P_{\text{dirty}} - AI.$$
  $$\text{MacDur} = \frac{1}{P_{\text{dirty}}} \sum_k t_k \, PV_k, \qquad D_{\text{mod}} = -\frac{1}{P_{\text{dirty}}}\frac{dP}{dy} = \frac{\text{MacDur}}{1 + y/m},$$
  $$\text{Convexity} = \frac{1}{P_{\text{dirty}}}\frac{d^2P}{dy^2} = \frac{1}{P_{\text{dirty}}} \sum_k t_k \left(t_k + \frac{1}{m}\right) \frac{PV_k}{(1 + y/m)^2}, \qquad \text{DV01} = \frac{P_{\text{dirty}} \cdot D_{\text{mod}}}{10{,}000}.$$
- **Continuous Compounding:** $PV_k = CF_k e^{-y t_k}$, $D_{\text{mod}} = \text{MacDur}$, $\text{Convexity} = \frac{1}{P_{\text{dirty}}}\sum_k t_k^2 PV_k$.
- **Simple Compounding ($1 + y t_k > 0$):** $PV_k = \frac{CF_k}{1 + y t_k}$.
- **Yield Solver:** Safeguarded Newton-Raphson constrained inside monotonic bracket $[y_{\text{lo}}, y_{\text{hi}}]$ with bisection fallback to $|f(y)| \le 10^{-22}$.

---

## 3. Demand Elasticity (`elasticity_engine`)
- **Arc Elasticity (Midpoint):**
  $$\varepsilon_{\text{arc}} = \frac{(Q_2 - Q_1) / \frac{Q_1 + Q_2}{2}}{(P_2 - P_1) / \frac{P_1 + P_2}{2}}.$$
- **Constant-Elasticity Log-Log OLS:** With $x_i = \ln P_i$, $y_i = \ln Q_i$ ($n \ge 3$, $\text{Var}(x) > 0$):
  $$\hat{\varepsilon} = \frac{S_{xy}}{S_{xx}}, \quad \hat{a} = \bar{y} - \hat{\varepsilon}\bar{x}, \quad SE(\hat{\varepsilon}) = \sqrt{\frac{SSR}{(n - 2) S_{xx}}}, \quad R^2 = 1 - \frac{SSR}{S_{yy}}.$$
- **95% Student-$t$ Critical Value ($t_{0.975, \nu}$, $\nu = n - 2$):** Solved via safeguarded Newton-Raphson on $I_{\frac{\nu}{\nu + t^2}}(\frac{\nu}{2}, \frac{1}{2}) = 0.05$ using Lentz's continued fraction and exact closed-form $B(\frac{\nu}{2}, \frac{1}{2})$ in 50-digit `Decimal`.
- **Classification:** `ELASTIC` if $CI_{\text{hi}} < -1$ or $CI_{\text{lo}} > 1$; `INELASTIC` if $CI_{\text{lo}} > -1$ and $CI_{\text{hi}} < 1$; else `INCONCLUSIVE`.
