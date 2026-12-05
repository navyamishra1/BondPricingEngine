import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Activity,
  Calculator,
  CheckCircle2,
  Layers,
  ShieldCheck,
  Table2,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useAppContext } from "../../app/AppContext";
import { ConfirmDialog, EmptyState, GlassPanel, MetricCard } from "../../components/Primitives";
import { apiClient } from "../../lib/api";
import { buildPlotSeries } from "../../lib/renderGeometry";

export function OverviewPage() {
  const {
    meta,
    refetchMeta,
    history,
    activeBond,
    batchRunsCount,
    selectHistoryEntry,
    clearHistory,
    setWorkbenchMode,
  } = useAppContext();
  const navigate = useNavigate();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [showPriceTable, setShowPriceTable] = useState(false);
  const [showCfTable, setShowCfTable] = useState(false);

  const durations = history.map((h) => h.duration_ms).filter(Boolean);
  const avgQuery = useQuery({
    queryKey: ["session-average", durations],
    queryFn: () => apiClient.getSessionAverage(durations),
    enabled: durations.length > 0,
  });

  const latestCfQuery = useQuery({
    queryKey: ["overview-cashflows", activeBond?.id],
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

  const verifyMutation = useMutation({
    mutationFn: () => apiClient.runVerify(),
    onSuccess: (res) => {
      refetchMeta();
      toast.success(
        res.verification.passed
          ? `Engine verified (${res.verification.summary})`
          : `Verification failed (${res.verification.summary})`,
      );
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const latest = history.find((h) => h.status === "OK") ?? null;
  const ver = meta?.last_verification ?? null;
  const verState = !ver
    ? "Not run"
    : meta && ver.git_sha !== meta.git_sha
      ? "Stale"
      : ver.passed
        ? "Verified"
        : "Failed";

  const pricePlotData = buildPlotSeries(
    [...history]
      .filter((h) => h.status === "OK")
      .reverse()
      .map((h, i) => ({
        seq: String(i + 1),
        isin: h.isin,
        clean: h.clean_price_per_100,
      })),
    "seq",
    ["clean"],
  );

  const cfPlotData = latestCfQuery.data
    ? buildPlotSeries(
        latestCfQuery.data.events.map((ev) => ({
          payment_date: ev.payment_date,
          amount: ev.amount.amount,
          status: ev.status,
          currency: ev.amount.currency,
        })),
        "payment_date",
        ["amount"],
      )
    : [];

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-[32px] font-semibold tracking-tight text-ink-primary sm:text-[40px]">
          Welcome to BondIQ
        </h1>
        <p className="mt-2 max-w-3xl text-[14px] text-ink-muted">
          Deterministic institutional fixed-income analytics powered by 50-digit Decimal arithmetic, exact
          day-count conventions, and independent QuantLib/mpmath numerical verification.
        </p>
      </section>

      {/* Five Metric Cards */}
      <section aria-label="Overview metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          index={0}
          title="Supported instrument types"
          value={meta ? String(meta.supported_instrument_types.length) : "—"}
          subtitle={meta ? meta.supported_instrument_types.join(", ") : "Loading metadata..."}
        />
        <MetricCard
          index={1}
          title="Latest pricing result"
          value={
            activeBond?.response?.price_per_100.clean.rounded ??
            (latest ? latest.clean_price_per_100 : "No calculation yet")
          }
          exact={latest ? latest.clean_price_per_100 : undefined}
          copyValue={latest?.clean_price_per_100}
          subtitle={
            latest ? `${latest.isin} · ${latest.duration_ms} ms` : "Run a calculation in Workbench"
          }
        />
        <MetricCard
          index={2}
          title="Average engine time"
          value={
            durations.length === 0
              ? "No requests yet"
              : avgQuery.data?.average_ms
                ? `${avgQuery.data.average_ms} ms`
                : "..."
          }
          subtitle="Session average (Decimal)"
        />
        <MetricCard
          index={3}
          title="Completed portfolio runs"
          value={String(batchRunsCount)}
          subtitle="Completed batch jobs this session"
        />
        <MetricCard
          index={4}
          title="Engine verification"
          value={
            <span
              className={
                verState === "Verified"
                  ? "text-semantic-positive"
                  : verState === "Stale"
                    ? "text-semantic-warning"
                    : verState === "Failed"
                      ? "text-semantic-danger"
                      : "text-ink-primary"
              }
            >
              {verState}
            </span>
          }
          subtitle={
            ver
              ? `${ver.git_sha.slice(0, 7)} · ${ver.timestamp.slice(0, 19).replace("T", " ")}`
              : "Run backend verification"
          }
        >
          <button
            type="button"
            disabled={verifyMutation.isPending}
            onClick={() => verifyMutation.mutate()}
            className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-accent/35 bg-accent/10 px-3 text-[12px] font-medium text-accent transition hover:bg-accent/20 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {verifyMutation.isPending ? "Running..." : "Run verification"}
          </button>
        </MetricCard>
      </section>

      {/* Quick Actions */}
      <section aria-label="Quick actions">
        <div className="section-label mb-3">Quick actions</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              label: "Price a Bond",
              icon: Calculator,
              onClick: () => {
                setWorkbenchMode("YIELD");
                navigate("/workbench");
              },
            },
            {
              label: "Solve Yield",
              icon: CheckCircle2,
              onClick: () => {
                setWorkbenchMode("CLEAN_PRICE");
                navigate("/workbench");
              },
            },
            {
              label: "Analyse Risk",
              icon: Activity,
              onClick: () => navigate("/risk"),
            },
            {
              label: "Run Elasticity Analysis",
              icon: TrendingUp,
              onClick: () => navigate("/analytics"),
            },
            {
              label: "Batch Portfolio Pricing",
              icon: Layers,
              onClick: () => navigate("/analytics?tab=portfolio"),
            },
          ].map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.onClick}
                className="glass-panel flex min-h-[54px] items-center gap-3 px-4 py-3 text-left text-[13px] font-medium text-ink-primary transition hover:-translate-y-0.5 hover:border-accent/40"
              >
                <Icon className="h-4 w-4 shrink-0 text-accent" />
                <span>{act.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Risk Strip */}
      <section aria-label="Latest risk strip">
        <div className="section-label mb-3">Latest calculation risk strip</div>
        {activeBond?.risk ? (
          <div className="grid gap-4 sm:grid-cols-3 min-w-0">
            <MetricCard
              title="Modified Duration"
              value={activeBond.risk.display?.modified_duration ?? activeBond.risk.modified_duration}
              exact={activeBond.risk.modified_duration}
              copyValue={activeBond.risk.modified_duration}
            />
            <MetricCard
              title="Convexity"
              value={activeBond.risk.display?.convexity ?? activeBond.risk.convexity}
              exact={activeBond.risk.convexity}
              copyValue={activeBond.risk.convexity}
            />
            <MetricCard
              title="DV01 (per 100)"
              value={activeBond.risk.display?.dv01_per_100 ?? activeBond.risk.dv01_per_100}
              exact={activeBond.risk.dv01_per_100}
              copyValue={activeBond.risk.dv01_per_100}
              subtitle={`Cash: ${activeBond.risk.display?.dv01_cash_amount ?? activeBond.risk.dv01_cash.amount} ${activeBond.risk.dv01_cash.currency}`}
            />
          </div>
        ) : (
          <EmptyState
            title="No risk profile yet"
            description="Price a bond in the Pricing Workbench to inspect real Modified Duration, Convexity, and DV01."
            action={
              <button
                type="button"
                onClick={() => navigate("/workbench")}
                className="min-h-[40px] rounded-control bg-accent px-4 text-[13px] font-semibold text-bg-primary"
              >
                Open Pricing Workbench
              </button>
            }
          />
        )}
      </section>

      {/* Visualizations */}
      <section className="grid gap-6 lg:grid-cols-2">
        <GlassPanel>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <div className="section-label">Session price history</div>
              <h2 className="text-[16px] font-semibold text-ink-primary">Clean Price per 100</h2>
            </div>
            {pricePlotData.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPriceTable(!showPriceTable)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] text-ink-primary hover:border-accent/40"
              >
                <Table2 className="h-3.5 w-3.5" />
                {showPriceTable ? "View as chart" : "View as table"}
              </button>
            )}
          </div>
          {pricePlotData.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-ink-muted">
              No actual pricing calculations recorded in this session yet.
            </p>
          ) : showPriceTable ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-white/10 text-ink-muted">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">ISIN</th>
                    <th className="py-2">Clean Price (per 100)</th>
                  </tr>
                </thead>
                <tbody>
                  {pricePlotData.map((row) => (
                    <tr key={row.seq} className="border-b border-white/5">
                      <td className="font-mono-num py-2 pr-3">{row.seq}</td>
                      <td className="py-2 pr-3">{row.isin}</td>
                      <td className="font-mono-num py-2">{row.clean}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={pricePlotData}>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="seq" stroke="#8FA0BA" fontSize={12} />
                  <YAxis stroke="#8FA0BA" fontSize={12} domain={["auto", "auto"]} />
                  <RechartsTooltip<number, string>
                    contentStyle={{
                      backgroundColor: "#131F34",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: "10px",
                    }}
                    formatter={(_v, _n, item) => [item?.payload?.clean ?? "", "Clean per 100"]}
                  />
                  <Line
                    type="monotone"
                    dataKey="__y_clean"
                    stroke="#42D9FF"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#42D9FF" }}
                    animationDuration={600}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassPanel>

        <GlassPanel>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <div className="section-label">Latest bond schedule</div>
              <h2 className="text-[16px] font-semibold text-ink-primary">Cash-Flow Overview</h2>
            </div>
            {cfPlotData.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCfTable(!showCfTable)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] text-ink-primary hover:border-accent/40"
              >
                <Table2 className="h-3.5 w-3.5" />
                {showCfTable ? "View as chart" : "View as table"}
              </button>
            )}
          </div>
          {cfPlotData.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-ink-muted">
              Price a bond to load its scheduled cash flows from /api/v1/cashflows.
            </p>
          ) : showCfTable ? (
            <div className="max-h-[240px] overflow-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-white/10 text-ink-muted">
                    <th className="py-2 pr-3">Payment Date</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cfPlotData.map((row, idx) => (
                    <tr key={idx} className="border-b border-white/5">
                      <td className="font-mono-num py-2 pr-3">{row.payment_date}</td>
                      <td className="font-mono-num py-2 pr-3">
                        {row.amount} {row.currency}
                      </td>
                      <td className="py-2">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cfPlotData}>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="payment_date" stroke="#8FA0BA" fontSize={11} />
                  <YAxis stroke="#8FA0BA" fontSize={12} />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "#131F34",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: "10px",
                    }}
                    formatter={(_v, _n, item) => [
                      `${item?.payload?.amount ?? ""} ${item?.payload?.currency ?? ""}`,
                      "CashAmount",
                    ]}
                  />
                  <Bar dataKey="__y_amount" fill="#42D9FF" radius={[4, 4, 0, 0]} animationDuration={600} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassPanel>
      </section>

      {/* Session History Table */}
      <GlassPanel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-ink-primary">Recent activity</h2>
            <p className="text-[12px] text-ink-muted">Session history, cleared when this tab closes</p>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-semantic-danger/40 px-3 text-[12px] text-semantic-danger hover:bg-semantic-danger/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear history
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-ink-muted">No calculations in this tab session yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-white/10 text-[12px] text-ink-muted">
                  <th className="py-2.5 pr-4">Instrument identifier</th>
                  <th className="py-2.5 pr-4">Calculation date and time</th>
                  <th className="py-2.5 pr-4">Clean price</th>
                  <th className="py-2.5 pr-4">Yield</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr
                    key={entry.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => {
                      selectHistoryEntry(entry);
                      navigate("/workbench");
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" || ev.key === " ") {
                        ev.preventDefault();
                        selectHistoryEntry(entry);
                        navigate("/workbench");
                      }
                    }}
                    className="cursor-pointer border-b border-white/5 transition hover:bg-white/5"
                  >
                    <td className="font-mono-num py-2.5 pr-4 font-medium">{entry.isin}</td>
                    <td className="font-mono-num py-2.5 pr-4 text-ink-muted">
                      {entry.timestamp.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="font-mono-num py-2.5 pr-4" title={entry.clean_price_per_100}>
                      {entry.response?.price_per_100.clean.rounded ?? entry.clean_price_per_100}
                    </td>
                    <td className="font-mono-num py-2.5 pr-4" title={`${entry.yield_percent}%`}>
                      {entry.response?.yield.display_percent ?? entry.yield_percent}%
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`rounded-chip px-2 py-0.5 text-[11px] font-medium ${
                          entry.status === "OK"
                            ? "bg-semantic-positive/15 text-semantic-positive"
                            : "bg-semantic-danger/15 text-semantic-danger"
                        }`}
                      >
                        {entry.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title="Clear session history?"
        description="This removes all calculation entries stored in this browser tab's sessionStorage."
        confirmLabel="Clear history"
        onConfirm={clearHistory}
      />
    </div>
  );
}
