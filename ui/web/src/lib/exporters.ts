import type { CashFlowsResponse, ElasticityResponse, PriceResponse } from "./types";

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvEscape(val: string | number | boolean | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportPriceJson(data: PriceResponse): void {
  downloadText(`${data.isin}_price.json`, JSON.stringify(data, null, 2), "application/json");
}

export function exportPriceCsv(data: PriceResponse): void {
  const rows: Array<[string, string, string]> = [
    ["field", "value", "unit"],
    ["isin", data.isin, "identifier"],
    ["settlement_date", data.settlement_date, "ISO-8601"],
    ["clean_price_per_100_exact", data.price_per_100.clean.exact, "per 100 face"],
    ["dirty_price_per_100_exact", data.price_per_100.dirty.exact, "per 100 face"],
    ["accrued_per_100_exact", data.price_per_100.accrued.exact, "per 100 face"],
    ["clean_cash_exact", data.cash_amount.clean.exact, data.cash_amount.clean.currency],
    ["dirty_cash_exact", data.cash_amount.dirty.exact, data.cash_amount.dirty.currency],
    ["accrued_cash_exact", data.cash_amount.accrued.exact, data.cash_amount.accrued.currency],
    ["yield_fraction", data.yield.fraction, "fraction"],
    ["yield_percent", data.yield.percent, "percent"],
    [
      "settlement_consideration_rounded",
      data.settlement_consideration?.rounded ?? "",
      data.settlement_consideration?.currency ?? "",
    ],
  ];
  const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
  downloadText(`${data.isin}_price.csv`, csv, "text/csv;charset=utf-8");
}

export function exportCashFlowsJson(data: CashFlowsResponse): void {
  downloadText(`${data.isin}_cashflows.json`, JSON.stringify(data, null, 2), "application/json");
}

export function exportCashFlowsCsv(data: CashFlowsResponse): void {
  const header = [
    "period_index",
    "accrual_start",
    "accrual_end",
    "coupon_date",
    "payment_date",
    "coupon_cash",
    "principal_cash",
    "total_cash",
    "currency",
    "event_kind",
    "status",
  ];
  const lines = [
    header.join(","),
    ...data.events.map((e) =>
      [
        e.period_index,
        e.accrual_start,
        e.accrual_end,
        e.coupon_date,
        e.payment_date,
        e.coupon_cash,
        e.principal_cash,
        e.amount.amount,
        e.amount.currency,
        e.event_kind,
        e.status,
      ]
        .map(csvEscape)
        .join(","),
    ),
  ];
  downloadText(`${data.isin}_cashflows.csv`, lines.join("\n"), "text/csv;charset=utf-8");
}

export function exportElasticityJson(data: ElasticityResponse): void {
  downloadText("bondiq_elasticity.json", JSON.stringify(data, null, 2), "application/json");
}
