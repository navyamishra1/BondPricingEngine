import { useEffect, useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import * as Tabs from "@radix-ui/react-tabs";
import { RotateCcw, Table2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useAppContext } from "../../app/AppContext";
import { DelayedSkeleton, EmptyState, GlassPanel, InfoTip, MetricCard } from "../../components/Primitives";
import { apiClient } from "../../lib/api";
import { buildPlotSeries, toPlotCoord } from "../../lib/renderGeometry";
import type { PriceResponse, RiskResponse, ScenarioResponse } from "../../lib/types";

export function RiskAnalyticsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeBond } = useAppContext();
  const navigate = useNavigate();

  const [risk, setRisk] = useState<RiskResponse | null>(activeBond?.risk ?? null);
  const [scenario, setScenario] = useState<ScenarioResponse | null>(null);
  const [loadingScen, setLoadingScen] = useState(false);
  const [startYield, setStartYield] = useState("");
  const [endYield, setEndYield] = useState("");
  const [sliderIdx, setSliderIdx] = useState<number>(20);
  const [debouncedIdx, setDebouncedIdx] = useState<number>(20);
  const [customYield, setCustomYield] = useState("");
  const [customResult, setCustomResult] = useState<PriceResponse | null>(null);
  const [showTable, setShowTable] = useState(false);
  const customAbortRef = useRef<AbortController | null>(null);
  const scenAbortRef = useRef<AbortController | null>(null);

  const loadScenario = async (customStart?: string, customEnd?: string) => {
    if (!activeBond?.response) return;
    scenAbortRef.current?.abort();
    const ctrl = new AbortController();
    scenAbortRef.current = ctrl;
    setLoadingScen(true);
    try {
      const basePct = activeBond.response.yield.percent;
      const [riskRes, scenRes] = await Promise.all([
        apiClient.getRisk(
          {
            term_sheet: activeBond.request.term_sheet,
            settlement: activeBond.request.settlement,
            quote: activeBond.request.quote,
          },
          ctrl.signal,
        ),
        apiClient.getScenario(
          {
            term_sheet: activeBond.request.term_sheet,
            settlement: activeBond.request.settlement,
            base_yield: basePct,
            yield_unit: "PERCENT",
            compounding: activeBond.request.quote.compounding,
            compounding_freq: activeBond.request.quote.compounding_freq,
            start_yield: customStart || undefined,
            end_yield: customEnd || undefined,
            num_points: 41,
          },
          ctrl.signal,
        ),
      ]);
      setRisk(riskRes);
      setScenario(scenRes);
      if (scenRes.points.length > 0) {
        const mid = (scenRes.points.length - 1) >> 1;
        setSliderIdx(mid);
        setDebouncedIdx(mid);
        if (!customStart) setStartYield(scenRes.points[0].yield_percent);
        if (!customEnd) setEndYield(scenRes.points[scenRes.points.length - 1].yield_percent);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        toast.error((err as Error).message);
      }
    } finally {
      setLoadingScen(false);
    }
  };

  useEffect(() => {
    void loadScenario();
    return () => {
      scenAbortRef.current?.abort();
      customAbortRef.current?.abort();
    };
  }, [activeBond?.id]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedIdx(sliderIdx), 150);
    return () => clearTimeout(id);
  }, [sliderIdx]);

  const handleCustomYieldCheck = async (val: string) => {
    setCustomYield(val);
    if (!activeBond?.request || !val.trim()) {
      setCustomResult(null);
      return;
    }
    customAbortRef.current?.abort();
    const ctrl = new AbortController();
    customAbortRef.current = ctrl;
    try {
      const res = await apiClient.priceBond(
        {
          term_sheet: activeBond.request.term_sheet,
          settlement: activeBond.request.settlement,
          quote: {
            quote_type: "YIELD",
            value: val.trim(),
            yield_unit: "PERCENT",
            compounding: activeBond.request.quote.compounding,
            compounding_freq: activeBond.request.quote.compounding_freq,
          },
          cash_mode: { enabled: false },
        },
        ctrl.signal,
      );
      setCustomResult(res);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setCustomResult(null);
      }
    }
  };

  if (!activeBond?.response) {
    return (
      <EmptyState
        title="No bond selected for risk analysis"
        description="Calculate a bond price in the Pricing Workbench first to compute duration, convexity, DV01, and yield scenarios."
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

  const points = scenario?.points ?? [];
  const activePoint = points[debouncedIdx] ?? points[0] ?? null;
  const plotData = buildPlotSeries(points, "yield_percent", ["clean_price_per_100", "dirty_price_per_100"]);
  const baseYieldCoord = scenario ? toPlotCoord(scenario.base_yield_percent) : undefined;

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="text-[28px] font-semibold text-ink-primary">Yield and Risk Analytics</h1>
          <p className="text-[13px] text-ink-muted">
            Analytical sensitivities and backend-repriced scenario curves for{" "}
            <span className="font-mono-num text-ink-primary">{activeBond.isin}</span>
          </p>
        </div>
      )}

      {/* Top 5 Risk Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 min-w-0">
        <MetricCard
          title="Yield to Maturity"
          value={risk ? `${risk.display?.ytm_percent ?? risk.ytm_percent}%` : "..."}
          exact={risk?.ytm_percent ? `${risk.ytm_percent}%` : undefined}
          copyValue={risk?.ytm_percent}
          subtitle={
            <span className="flex flex-wrap items-center gap-1 min-w-0 max-w-full [overflow-wrap:anywhere]">
              <span>Fraction: {risk?.ytm_fraction ?? "—"}</span>
              <InfoTip text="Internal rate of return equating discounted future cash flows to dirty price." />
            </span>
          }
        />
        <MetricCard
          title="Macaulay Duration"
          value={risk ? (risk.display?.macaulay_duration ?? risk.macaulay_duration) : "..."}
          exact={risk?.macaulay_duration}
          copyValue={risk?.macaulay_duration}
          subtitle={
            <span className="flex flex-wrap items-center gap-1 min-w-0 max-w-full">
              <span>Years weighted by PV</span>
              <InfoTip text="Weighted average time (in years) until the bond's cash flows are received." />
            </span>
          }
        />
        <MetricCard
          title="Modified Duration"
          value={risk ? (risk.display?.modified_duration ?? risk.modified_duration) : "..."}
          exact={risk?.modified_duration}
          copyValue={risk?.modified_duration}
          subtitle={
            <span className="flex flex-wrap items-center gap-1 min-w-0 max-w-full">
              <span>% sensitivity per +1% yield</span>
              <InfoTip text="First-order percentage price sensitivity to a parallel shift in yield." />
            </span>
          }
        />
        <MetricCard
          title="Convexity"
          value={risk ? (risk.display?.convexity ?? risk.convexity) : "..."}
          exact={risk?.convexity}
          copyValue={risk?.convexity}
          subtitle={
            <span className="flex flex-wrap items-center gap-1 min-w-0 max-w-full">
              <span>Second-order curvature</span>
              <InfoTip text="Measures the curvature of the price-yield curve; strictly positive for Tier 1 bullet/zero bonds." />
            </span>
          }
        />
        <MetricCard
          title="DV01 (per 100)"
          value={risk ? (risk.display?.dv01_per_100 ?? risk.dv01_per_100) : "..."}
          exact={risk?.dv01_per_100}
          copyValue={risk?.dv01_per_100}
          subtitle={
            <span className="flex flex-wrap items-center gap-1 min-w-0 max-w-full [overflow-wrap:anywhere]">
              <span>
                Cash: {risk?.display?.dv01_cash_amount ?? risk?.dv01_cash.amount ?? "—"}{" "}
                {risk?.dv01_cash.currency ?? ""}
              </span>
              <InfoTip text="Dollar value of 1 basis point: price change per 0.01% yield increase." />
            </span>
          }
        />
      </section>

      <Tabs.Root defaultValue="sensitivity" className="space-y-4">
        <Tabs.List className="inline-flex rounded-control border border-white/10 bg-bg-primary/70 p-1">
          <Tabs.Trigger
            value="sensitivity"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Sensitivity
          </Tabs.Trigger>
          <Tabs.Trigger
            value="definitions"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Definitions
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="sensitivity" className="space-y-4">
          <GlassPanel>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="sc-start" className="block text-[12px] text-ink-muted">
                    Start yield (%)
                  </label>
                  <input
                    id="sc-start"
                    type="text"
                    value={startYield}
                    onChange={(e) => setStartYield(e.target.value)}
                    className="font-mono-num mt-1 w-28 min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor="sc-end" className="block text-[12px] text-ink-muted">
                    End yield (%)
                  </label>
                  <input
                    id="sc-end"
                    type="text"
                    value={endYield}
                    onChange={(e) => setEndYield(e.target.value)}
                    className="font-mono-num mt-1 w-28 min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadScenario(startYield, endYield)}
                  className="min-h-[38px] rounded-control bg-accent px-4 text-[13px] font-semibold text-bg-primary"
                >
                  Apply Grid
                </button>
                <button
                  type="button"
                  onClick={() => void loadScenario()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset to around base yield
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowTable(!showTable)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
              >
                <Table2 className="h-3.5 w-3.5" />
                {showTable ? "View as chart" : "View as table"}
              </button>
            </div>

            <DelayedSkeleton loading={loadingScen} className="h-[280px] w-full rounded-panel">
              {showTable ? (
                <div className="max-h-[300px] overflow-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-white/10 text-ink-muted">
                        <th className="py-2 pr-4">Yield (%)</th>
                        <th className="py-2 pr-4">Clean Price (per 100)</th>
                        <th className="py-2 pr-4">Dirty Price (per 100)</th>
                        <th className="py-2">Delta vs Base</th>
                      </tr>
                    </thead>
                    <tbody>
                      {points.map((pt, idx) => (
                        <tr key={idx} className="border-b border-white/5">
                          <td className="font-mono-num py-1.5 pr-4">{pt.yield_percent}%</td>
                          <td className="font-mono-num py-1.5 pr-4">{pt.clean_price_per_100}</td>
                          <td className="font-mono-num py-1.5 pr-4">{pt.dirty_price_per_100}</td>
                          <td className="font-mono-num py-1.5">{pt.delta_clean_per_100}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={plotData}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="__x" type="number" domain={["auto", "auto"]} stroke="#8FA0BA" fontSize={12} unit="%" />
                      <YAxis stroke="#8FA0BA" fontSize={12} domain={["auto", "auto"]} />
                      <RechartsTooltip<number, string>
                        contentStyle={{
                          backgroundColor: "#131F34",
                          border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: "10px",
                        }}
                        labelFormatter={(_v, payload) =>
                          `Yield: ${payload?.[0]?.payload?.yield_percent ?? ""}%`
                        }
                        formatter={(_v, name, item) => [
                          name === "__y_clean_price_per_100"
                            ? item?.payload?.clean_price_per_100
                            : item?.payload?.dirty_price_per_100,
                          name === "__y_clean_price_per_100" ? "Clean (per 100)" : "Dirty (per 100)",
                        ]}
                      />
                      {baseYieldCoord !== undefined && (
                        <ReferenceLine
                          x={baseYieldCoord}
                          stroke="#42D9FF"
                          strokeDasharray="4 4"
                          label={{ value: "Base", fill: "#42D9FF", fontSize: 11 }}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="__y_clean_price_per_100"
                        stroke="#42D9FF"
                        strokeWidth={2}
                        dot={false}
                        animationDuration={600}
                      />
                      <Line
                        type="monotone"
                        dataKey="__y_dirty_price_per_100"
                        stroke="#777BFA"
                        strokeWidth={1.75}
                        dot={false}
                        animationDuration={600}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </DelayedSkeleton>

            {/* Scenario Index Slider */}
            {points.length > 1 && (
              <div className="mt-6 space-y-4 border-t border-white/10 pt-5">
                <div className="flex items-center justify-between">
                  <span className="section-label">Scenario grid explorer (backend indices 0..{points.length - 1})</span>
                  <span className="font-mono-num text-[13px] text-accent">
                    Index {sliderIdx} · {points[sliderIdx]?.yield_percent}%
                  </span>
                </div>
                <Slider.Root
                  min={0}
                  max={points.length - 1}
                  step={1}
                  value={[sliderIdx]}
                  onValueChange={([val]) => setSliderIdx(val)}
                  className="relative flex h-6 w-full touch-none select-none items-center"
                >
                  <Slider.Track className="relative h-1.5 flex-1 rounded-full bg-white/15">
                    <Slider.Range className="absolute h-full rounded-full bg-accent" />
                  </Slider.Track>
                  <Slider.Thumb
                    aria-label="Scenario yield index"
                    className="block h-5 w-5 rounded-full border-2 border-accent bg-bg-solid shadow"
                  />
                </Slider.Root>

                {activePoint && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
                    <div className="glass-panel min-w-0 max-w-full overflow-hidden p-3">
                      <div className="section-label">Scenario yield</div>
                      <div className="font-mono-num mt-1 text-[16px] font-semibold [overflow-wrap:anywhere]">
                        {activePoint.display_yield_percent ?? activePoint.yield_percent}%
                      </div>
                      {activePoint.display_yield_percent &&
                        activePoint.display_yield_percent !== activePoint.yield_percent && (
                          <div className="mt-1 font-mono-num text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: {activePoint.yield_percent}%
                          </div>
                        )}
                    </div>
                    <div className="glass-panel price-per-100-surface min-w-0 max-w-full overflow-hidden p-3">
                      <div className="section-label">Scenario clean price</div>
                      <div className="font-mono-num mt-1 text-[16px] font-semibold [overflow-wrap:anywhere]">
                        {activePoint.display_clean_price_per_100 ?? activePoint.clean_price_per_100}
                      </div>
                      <div className="mt-1 font-mono-num text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                        Exact: {activePoint.clean_price_per_100}
                      </div>
                    </div>
                    <div className="glass-panel price-per-100-surface min-w-0 max-w-full overflow-hidden p-3">
                      <div className="section-label">Scenario dirty price</div>
                      <div className="font-mono-num mt-1 text-[16px] font-semibold [overflow-wrap:anywhere]">
                        {activePoint.display_dirty_price_per_100 ?? activePoint.dirty_price_per_100}
                      </div>
                      <div className="mt-1 font-mono-num text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                        Exact: {activePoint.dirty_price_per_100}
                      </div>
                    </div>
                    <div className="glass-panel min-w-0 max-w-full overflow-hidden p-3">
                      <div className="section-label">Clean delta vs base</div>
                      <div className="font-mono-num mt-1 text-[16px] font-semibold [overflow-wrap:anywhere]">
                        {activePoint.display_delta_clean_per_100 ?? activePoint.delta_clean_per_100}
                      </div>
                      <div className="mt-1 font-mono-num text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                        Exact: {activePoint.delta_clean_per_100}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 min-w-0">
                  <div className="min-w-0">
                    <label htmlFor="sc-custom-y" className="block text-[12px] text-ink-muted">
                      Evaluate arbitrary yield via backend (%)
                    </label>
                    <input
                      id="sc-custom-y"
                      type="text"
                      placeholder="e.g. 8.125"
                      value={customYield}
                      onChange={(e) => void handleCustomYieldCheck(e.target.value)}
                      className="font-mono-num mt-1 w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    />
                  </div>
                  {customResult && (
                    <div className="glass-panel price-per-100-surface min-w-0 max-w-full overflow-hidden p-3 text-[12px]">
                      <div className="section-label">
                        Direct backend repricing at{" "}
                        {customResult.yield.display_percent ?? customResult.yield.percent}%
                      </div>
                      <div className="font-mono-num mt-1 text-ink-primary [overflow-wrap:anywhere]">
                        Clean: {customResult.price_per_100.clean.exact} | Dirty:{" "}
                        {customResult.price_per_100.dirty.exact}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </GlassPanel>
        </Tabs.Content>

        <Tabs.Content value="definitions">
          <GlassPanel className="space-y-3 text-[13px] text-ink-muted">
            <p>
              <strong className="text-ink-primary">Macaulay Duration:</strong> Present-value-weighted average time to
              receipt of cash flows in years.
            </p>
            <p>
              <strong className="text-ink-primary">Modified Duration:</strong> First-order percentage price sensitivity
              computed analytically as -(1/P) dP/dy.
            </p>
            <p>
              <strong className="text-ink-primary">Convexity:</strong> Second-order curvature (1/P) d2P/dy2 computed in
              50-digit Decimal.
            </p>
            <p className="text-[12px]">
              Note: Per-cash-flow present-value risk contribution is intentionally hidden because the verified Tier 1
              backend omits per-cash-flow PV attribution.
            </p>
          </GlassPanel>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
