/**
 * Render-only chart geometry helpers.
 *
 * This is the ONLY file in ui/web/src permitted to convert Decimal strings
 * into JavaScript numbers, strictly for positioning Recharts axes and marks.
 * All tooltips, labels, exports, and displayed values MUST render original backend strings.
 */

export function toPlotCoord(decimalString: string): number {
  const parsed = Number(decimalString);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildPlotSeries<T extends object>(
  rows: readonly T[],
  xField: keyof T,
  yFields: readonly (keyof T)[],
): Array<T & Record<string, number>> {
  return rows.map((row) => {
    const rec = row as Record<string, unknown>;
    const coords: Record<string, number> = {
      __x: toPlotCoord(String(rec[String(xField)] ?? "0")),
    };
    for (const yf of yFields) {
      coords[`__y_${String(yf)}`] = toPlotCoord(String(rec[String(yf)] ?? "0"));
    }
    return { ...row, ...coords };
  });
}
