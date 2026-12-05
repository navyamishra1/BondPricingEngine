import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpDown, Download, Table2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppContext } from "../../app/AppContext";
import {
  CashAmountDisplay,
  DelayedSkeleton,
  EmptyState,
  GlassPanel,
} from "../../components/Primitives";
import { apiClient } from "../../lib/api";
import { exportCashFlowsCsv, exportCashFlowsJson } from "../../lib/exporters";
import { buildPlotSeries } from "../../lib/renderGeometry";
import type { CashFlowEvent } from "../../lib/types";

export function CashFlowsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeBond } = useAppContext();
  const navigate = useNavigate();
  const [selectedEvent, setSelectedEvent] = useState<CashFlowEvent | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [showTable, setShowTable] = useState(false);

  const cfQuery = useQuery({
    queryKey: ["cashflows-page", activeBond?.id],
    queryFn: ({ signal }) =>
      apiClient.getCashFlows(
        {
          term_sheet: activeBond!.request.term_sheet,
          settlement: activeBond!.request.settlement,
        },
        signal,
      ),
    enabled: Boolean(activeBond?.request),
  });

  if (!activeBond?.response) {
    return (
      <EmptyState
        title="No bond selected for cash-flow schedule"
        description="Calculate a bond in the Pricing Workbench to inspect its deterministic coupon and principal timeline."
        action={
          <button
            type="button"
            onClick={() => navigate("/workbench")}
            className="min-h-[42px] rounded-control bg-accent px-5 text-[13px] font-semibold text-bg-primary"
          >
            Go to Pricing Workbench
          </button>
        }
      />
    );
  }

  const data = cfQuery.data;
  const events = data ? (sortAsc ? data.events : [...data.events].reverse()) : [];
  const plotRows = (data?.events ?? []).map((ev) => ({
    ...ev,
    total_amount_str: ev.amount.amount,
  }));
  const plotWithTotal = buildPlotSeries(plotRows, "payment_date", [
    "total_amount_str",
    "coupon_cash",
    "principal_cash",
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h1 className="text-[28px] font-semibold text-ink-primary">Cash-Flow Visualizer</h1>
            <p className="font-mono-num text-[13px] text-ink-muted">
              {activeBond.isin} · Settlement {data?.settlement_date ?? activeBond.response.settlement_date}
            </p>
          </div>
        ) : (
          <p className="font-mono-num text-[13px] text-ink-muted">
            {activeBond.isin} · Settlement {data?.settlement_date ?? activeBond.response.settlement_date}
          </p>
        )}
        {data && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportCashFlowsJson(data)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
            >
              <Download className="h-3.5 w-3.5 text-accent" /> Export JSON
            </button>
            <button
              type="button"
              onClick={() => exportCashFlowsCsv(data)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
            >
              <Download className="h-3.5 w-3.5 text-accent" /> Export CSV
            </button>
          </div>
        )}
      </div>

      <DelayedSkeleton loading={cfQuery.isLoading} className="h-[300px] w-full rounded-panel">
        {data && (
          <>
            <GlassPanel>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-[12px] text-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm bg-ink-faint" /> Paid
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm bg-accent" /> After settlement (Coupon)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm bg-accent-secondary" /> Final principal
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTable(!showTable)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  {showTable ? "View as chart" : "View as table"}
                </button>
              </div>

              {!showTable && (
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={plotWithTotal}>
                      <defs>
                        <pattern id="paidHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                          <rect width="6" height="6" fill="#3B4963" />
                          <line x1="0" y1="0" x2="0" y2="6" stroke="#5F7190" strokeWidth="2" />
                        </pattern>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="payment_date" stroke="#8FA0BA" fontSize={11} />
                      <YAxis stroke="#8FA0BA" fontSize={12} />
                      <RechartsTooltip<number, string>
                        contentStyle={{
                          backgroundColor: "#131F34",
                          border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: "10px",
                        }}
                        formatter={(_v, _n, item) => {
                          const ev = item?.payload as CashFlowEvent | undefined;
                          if (!ev) return ["", ""];
                          return [
                            `${ev.amount.amount} ${ev.amount.currency} (${ev.event_kind})`,
                            `Accrual ${ev.accrual_start} -> ${ev.accrual_end}`,
                          ];
                        }}
                      />
                      <Bar
                        dataKey="__y_total_amount_str"
                        radius={[4, 4, 0, 0]}
                        animationDuration={600}
                        onClick={(barData) => {
                          const ev = barData as unknown as CashFlowEvent;
                          if (ev?.period_index) setSelectedEvent(ev);
                        }}
                      >
                        {plotWithTotal.map((entry) => {
                          const isSel = selectedEvent?.period_index === entry.period_index;
                          const fill =
                            entry.status === "paid"
                              ? "url(#paidHatch)"
                              : entry.status === "final"
                                ? "#777BFA"
                                : "#42D9FF";
                          return (
                            <Cell
                              key={entry.period_index}
                              fill={fill}
                              stroke={isSel ? "#42D9FF" : "none"}
                              strokeWidth={isSel ? 2 : 0}
                              cursor="pointer"
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </GlassPanel>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="glass-panel p-4">
                <div className="section-label">Scheduled events</div>
                <div className="font-mono-num mt-1 text-[20px] font-semibold">{data.event_count}</div>
              </div>
              <CashAmountDisplay
                label="Total Remaining Cash Flows"
                value={data.remaining_cash_total.amount}
                currency={data.remaining_cash_total.currency}
              />
            </div>

            <GlassPanel>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[16px] font-semibold">Cash-Flow Schedule</h2>
                <button
                  type="button"
                  onClick={() => setSortAsc(!sortAsc)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px]"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" /> Sort by date ({sortAsc ? "Asc" : "Desc"})
                </button>
              </div>
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 bg-bg-solid">
                    <tr className="border-b border-white/10 text-[12px] text-ink-muted">
                      <th className="py-2.5 pr-4">Coupon date</th>
                      <th className="py-2.5 pr-4">Payment date</th>
                      <th className="py-2.5 pr-4">Amount</th>
                      <th className="py-2.5 pr-4">Type</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => {
                      const isSel = selectedEvent?.period_index === ev.period_index;
                      return (
                        <tr
                          key={ev.period_index}
                          tabIndex={0}
                          onClick={() => setSelectedEvent(ev)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedEvent(ev);
                            }
                          }}
                          className={`cursor-pointer border-b border-white/5 transition hover:bg-white/5 ${
                            isSel ? "bg-accent/10" : ""
                          }`}
                        >
                          <td className="font-mono-num py-2.5 pr-4">{ev.coupon_date}</td>
                          <td className="font-mono-num py-2.5 pr-4">{ev.payment_date}</td>
                          <td className="font-mono-num py-2.5 pr-4">
                            {ev.amount.amount} {ev.amount.currency}
                          </td>
                          <td className="py-2.5 pr-4">{ev.event_kind}</td>
                          <td className="py-2.5">
                            <span
                              className={`rounded-chip px-2 py-0.5 text-[11px] ${
                                ev.status === "final"
                                  ? "bg-accent-secondary/20 text-ink-primary"
                                  : ev.status === "upcoming"
                                    ? "bg-accent/15 text-accent"
                                    : "bg-white/10 text-ink-muted"
                              }`}
                            >
                              {ev.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </GlassPanel>
          </>
        )}
      </DelayedSkeleton>

      {/* Event Detail Drawer (360px) */}
      {selectedEvent && (
        <aside
          aria-label="Cash-flow event details"
          className="fixed bottom-0 right-0 top-0 z-50 w-full border-l border-white/15 bg-bg-solid p-5 shadow-2xl sm:w-[360px]"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-[16px] font-semibold">Period #{selectedEvent.period_index}</h3>
            <button
              type="button"
              onClick={() => setSelectedEvent(null)}
              aria-label="Close event drawer"
              className="rounded-control p-1 text-ink-muted hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <dl className="mt-4 space-y-3 text-[13px]">
            <div>
              <dt className="text-ink-muted">Accrual start / end</dt>
              <dd className="font-mono-num">
                {selectedEvent.accrual_start} → {selectedEvent.accrual_end}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Payment date</dt>
              <dd className="font-mono-num">
                {selectedEvent.payment_date}{" "}
                {selectedEvent.payment_adjusted ? "(Business-day adjusted)" : "(Unadjusted)"}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Coupon cash</dt>
              <dd className="font-mono-num">
                {selectedEvent.coupon_cash} {selectedEvent.amount.currency}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Principal cash</dt>
              <dd className="font-mono-num">
                {selectedEvent.principal_cash} {selectedEvent.amount.currency}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Total CashAmount</dt>
              <dd className="font-mono-num text-[16px] font-semibold text-accent">
                {selectedEvent.amount.amount} {selectedEvent.amount.currency}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Status</dt>
              <dd>{selectedEvent.status}</dd>
            </div>
          </dl>
        </aside>
      )}
    </div>
  );
}
