import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import Papa from "papaparse";
import { AlertTriangle, Download, Sparkles, Table2, Upload } from "lucide-react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useAppContext } from "../../app/AppContext";
import { DelayedSkeleton, GlassPanel, SegmentedControl } from "../../components/Primitives";
import { apiClient, ApiClientError } from "../../lib/api";
import { exportElasticityJson } from "../../lib/exporters";
import { buildPlotSeries } from "../../lib/renderGeometry";
import type { ElasticityResponse } from "../../lib/types";
import elasticDemoCsv from "../../../../../data/sample/ui_demo/elasticity_elastic.csv?raw";

export function ElasticityLabPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { setLastElasticity, setLastError } = useAppContext();

  const [file, setFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<Array<Record<string, string>>>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [priceCol, setPriceCol] = useState("price");
  const [qtyCol, setQtyCol] = useState("quantity");
  const [syntheticMode, setSyntheticMode] = useState(false);

  const [axisScale, setAxisScale] = useState<"linear" | "log">("linear");
  const [showTable, setShowTable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ElasticityResponse | null>(null);

  const handleFileSelected = (selected: File) => {
    setFile(selected);
    setSyntheticMode(false);
    setErrorMsg(null);
    Papa.parse<Record<string, string>>(selected, {
      header: true,
      skipEmptyLines: true,
      preview: 50,
      complete: (res) => {
        const cols = res.meta.fields ?? [];
        setColumns(cols);
        setPreviewRows(res.data);
        const pMatch = cols.find((c) => c.toLowerCase().includes("price")) ?? cols[0] ?? "price";
        const qMatch = cols.find((c) => c.toLowerCase().includes("quant") || c.toLowerCase().includes("qty")) ?? cols[1] ?? "quantity";
        setPriceCol(pMatch);
        setQtyCol(qMatch);
      },
      error: (err) => toast.error(err.message),
    });
  };

  const loadSynthetic = () => {
    const demoFile = new File([elasticDemoCsv], "elasticity_elastic.csv", { type: "text/csv" });
    handleFileSelected(demoFile);
    setSyntheticMode(true);
    toast.info("Loaded seeded synthetic elasticity dataset");
  };

  const handleAnalyze = async () => {
    if (!file) {
      toast.error("Upload a CSV file or load the synthetic dataset first.");
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.analyzeElasticityCsv(file, priceCol, qtyCol);
      setResult(res);
      setLastElasticity(res);
      setLastError(null);
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      if (apiErr) setLastError(apiErr);
      const msg = (err as Error).message;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const plotData = result ? buildPlotSeries(result.observations, "price", ["quantity"]) : [];
  const ols = result?.ols ?? null;

  const badgeClass =
    ols?.classification === "ELASTIC"
      ? "border-semantic-positive text-semantic-positive bg-semantic-positive/10"
      : ols?.classification === "INELASTIC"
        ? "border-accent text-accent bg-accent/10"
        : "border-semantic-warning text-semantic-warning bg-semantic-warning/10";

  const ruleText =
    ols?.classification === "ELASTIC"
      ? "ELASTIC: Entire confidence interval lies outside the interval [-1, 1]."
      : ols?.classification === "INELASTIC"
        ? "INELASTIC: Entire confidence interval lies inside (-1, 1)."
        : "INCONCLUSIVE: Interval touches or crosses a boundary, so the data cannot establish which category applies.";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h1 className="text-[28px] font-semibold text-ink-primary">Elasticity Lab</h1>
            <p className="text-[13px] text-ink-muted">
              Midpoint arc elasticity and 50-digit Decimal log-log OLS estimation
            </p>
          </div>
        ) : (
          <div className="text-[13px] text-ink-muted">
            Midpoint arc elasticity and 50-digit Decimal log-log OLS estimation
          </div>
        )}
        <button
          type="button"
          onClick={loadSynthetic}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-accent/35 bg-accent/10 px-4 text-[13px] font-medium text-accent hover:bg-accent/20"
        >
          <Sparkles className="h-4 w-4" /> Use synthetic demonstration dataset
        </button>
      </div>

      <div className="rounded-control border border-white/15 bg-white/5 px-4 py-2.5 text-[12px] text-ink-muted">
        Observational data; elasticity is not a causal estimate.
      </div>

      {syntheticMode && (
        <div className="rounded-control border border-semantic-warning/40 bg-semantic-warning/10 px-4 py-2 text-[12px] text-semantic-warning">
          Synthetic demonstration data (seeded CSV).
        </div>
      )}

      {/* Step 1: Upload */}
      <GlassPanel className="space-y-4">
        <div className="section-label">Step 1 · Upload & Map Columns</div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFileSelected(f);
          }}
          className="flex flex-col items-center justify-center rounded-panel border border-dashed border-white/20 bg-bg-primary/50 p-6 text-center"
        >
          <Upload className="mb-2 h-6 w-6 text-accent" />
          <p className="text-[13px] text-ink-primary">
            {file ? `Selected: ${file.name}` : "Drag and drop CSV observations here"}
          </p>
          <label className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center rounded-control border border-white/15 bg-white/5 px-4 text-[12px] font-medium hover:border-accent/40">
            Choose File
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
              }}
            />
          </label>
        </div>

        {columns.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
            <div>
              <label htmlFor="el-pcol" className="block text-[12px] text-ink-muted">
                Price column
              </label>
              <select
                id="el-pcol"
                value={priceCol}
                onChange={(e) => setPriceCol(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="el-qcol" className="block text-[12px] text-ink-muted">
                Quantity column
              </label>
              <select
                id="el-qcol"
                value={qtyCol}
                onChange={(e) => setQtyCol(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={loading}
              className="min-h-[40px] rounded-control bg-accent px-5 text-[13px] font-semibold text-bg-primary disabled:opacity-60"
            >
              {loading ? "Analysing..." : "Analyse"}
            </button>
          </div>
        )}

        {previewRows.length > 0 && (
          <div tabIndex={0} aria-label="CSV column preview" className="max-h-[180px] overflow-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-white/10 text-ink-muted">
                  {columns.map((c) => (
                    <th key={c} className="py-1.5 pr-4">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.slice(0, 50).map((r, i) => (
                  <tr key={i} className="border-b border-white/5">
                    {columns.map((c) => (
                      <td key={c} className="font-mono-num py-1 pr-4">
                        {r[c]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>

      {errorMsg && (
        <div role="alert" className="glass-panel border-semantic-danger/50 bg-semantic-danger/10 p-4 text-[13px] text-semantic-danger">
          {errorMsg}
        </div>
      )}

      {/* Step 3: Results */}
      <DelayedSkeleton loading={loading} className="h-[320px] w-full rounded-panel">
        {result && (
          <div className="space-y-6">
            {result.positive_elasticity_anomalous && (
              <div className="glass-panel flex items-center gap-3 border-semantic-warning/50 bg-semantic-warning/10 p-4 text-[13px] text-semantic-warning">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <span>
                  Positive elasticity anomaly (<code>positive_elasticity_anomalous</code>): estimated demand slope
                  exceeds 0.
                </span>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12 min-w-0">
              <GlassPanel className="space-y-4 lg:col-span-7 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="section-label">Observed Demand Scatter</div>
                    <p className="text-[12px] text-ink-muted">Fitted line not provided by the backend.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-36">
                      <SegmentedControl
                        name="el-axis"
                        value={axisScale}
                        onChange={setAxisScale}
                        options={[
                          { value: "linear", label: "Linear" },
                          { value: "log", label: "Log" },
                        ]}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTable(!showTable)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-control border border-white/15 px-3 text-[12px]"
                    >
                      <Table2 className="h-3.5 w-3.5" />
                      {showTable ? "Chart" : "Table"}
                    </button>
                  </div>
                </div>

                {showTable ? (
                  <div tabIndex={0} aria-label="Observations table" className="max-h-[260px] overflow-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-white/10 text-ink-muted">
                          <th className="py-2 pr-4">Price</th>
                          <th className="py-2">Quantity</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.observations.map((o, i) => (
                          <tr key={i} className="border-b border-white/5">
                            <td className="font-mono-num py-1.5 pr-4">{o.price}</td>
                            <td className="font-mono-num py-1.5">{o.quantity}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div aria-hidden="true" className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                        <XAxis
                          dataKey="__x"
                          type="number"
                          scale={axisScale}
                          domain={["auto", "auto"]}
                          name="Price"
                          stroke="#8FA0BA"
                          fontSize={12}
                        />
                        <YAxis
                          dataKey="__y_quantity"
                          type="number"
                          scale={axisScale}
                          domain={["auto", "auto"]}
                          name="Quantity"
                          stroke="#8FA0BA"
                          fontSize={12}
                        />
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: "#131F34",
                            border: "1px solid rgba(255,255,255,0.15)",
                            borderRadius: "10px",
                          }}
                          formatter={(_v, _n, item) => [
                            `P=${item?.payload?.price ?? ""}, Q=${item?.payload?.quantity ?? ""}`,
                            "Observation",
                          ]}
                        />
                        <Scatter data={plotData} fill="#42D9FF" />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </GlassPanel>

              <GlassPanel className="space-y-4 lg:col-span-5 min-w-0">
                {result.sample_size === 2 || !ols ? (
                  <Tabs.Root key="arc-only" defaultValue="arc">
                    <Tabs.List className="inline-flex rounded-control border border-white/10 bg-bg-primary/70 p-1">
                      <Tabs.Trigger
                        value="arc"
                        className="min-h-[36px] rounded-[8px] px-3 text-[12px] font-medium data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
                      >
                        Arc elasticity
                      </Tabs.Trigger>
                    </Tabs.List>
                    <Tabs.Content value="arc" className="mt-4 space-y-3">
                      <p className="text-[12px] text-semantic-warning">
                        Two observations cannot support log-log OLS regression or elasticity classification.
                      </p>
                      <div className="rounded-chip border border-white/15 bg-white/5 px-3 py-1 text-[11px] inline-block">
                        Point estimates, not classified
                      </div>
                      {result.arc_estimates.map((a, i) => (
                        <div key={i} className="glass-panel min-w-0 p-3 text-[12px]">
                          <div className="font-mono-num [overflow-wrap:anywhere]">
                            ({a.price_1}, {a.quantity_1}) ↔ ({a.price_2}, {a.quantity_2})
                          </div>
                          <div className="font-mono-num mt-1 text-[15px] font-semibold text-accent [overflow-wrap:anywhere]">
                            {a.display_arc_elasticity ?? a.arc_elasticity}
                          </div>
                          <div className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: {a.arc_elasticity}
                          </div>
                        </div>
                      ))}
                    </Tabs.Content>
                  </Tabs.Root>
                ) : (
                  <Tabs.Root key="full-ols" defaultValue="ols">
                    <Tabs.List className="inline-flex rounded-control border border-white/10 bg-bg-primary/70 p-1">
                      <Tabs.Trigger
                        value="ols"
                        className="min-h-[36px] rounded-[8px] px-3 text-[12px] font-medium text-ink-muted data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
                      >
                        Log-log OLS regression
                      </Tabs.Trigger>
                      <Tabs.Trigger
                        value="arc"
                        className="min-h-[36px] rounded-[8px] px-3 text-[12px] font-medium text-ink-muted data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
                      >
                        Arc elasticity
                      </Tabs.Trigger>
                    </Tabs.List>

                    <Tabs.Content value="ols" className="mt-4 space-y-4">
                      <div className={`rounded-control border p-3 ${badgeClass}`}>
                        <div className="text-[13px] font-semibold">{ols.classification}</div>
                        <p className="mt-1 text-[12px] opacity-90">{ruleText}</p>
                      </div>
                      <dl className="grid gap-3 text-[13px] sm:grid-cols-2 min-w-0">
                        <div className="min-w-0">
                          <dt className="text-ink-muted">Elasticity coefficient</dt>
                          <dd className="font-mono-num text-[16px] font-semibold [overflow-wrap:anywhere]">
                            {ols.display?.elasticity ?? ols.elasticity}
                          </dd>
                          <dd className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: {ols.elasticity}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-muted">Standard error</dt>
                          <dd className="font-mono-num [overflow-wrap:anywhere]">
                            {ols.display?.standard_error ?? ols.standard_error}
                          </dd>
                          <dd className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: {ols.standard_error}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-muted">R-squared</dt>
                          <dd className="font-mono-num [overflow-wrap:anywhere]">
                            {ols.display?.r_squared ?? ols.r_squared}
                          </dd>
                          <dd className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: {ols.r_squared}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-muted">Sample size</dt>
                          <dd className="font-mono-num">{ols.sample_size}</dd>
                        </div>
                        <div className="sm:col-span-2 min-w-0">
                          <dt className="text-ink-muted">95% confidence interval</dt>
                          <dd className="font-mono-num [overflow-wrap:anywhere]">
                            [{ols.display?.ci_lower ?? ols.ci_lower}, {ols.display?.ci_upper ?? ols.ci_upper}]
                          </dd>
                          <dd className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                            Exact: [{ols.ci_lower}, {ols.ci_upper}]
                          </dd>
                        </div>
                      </dl>
                    </Tabs.Content>

                    <Tabs.Content value="arc" className="mt-4 space-y-3">
                      <span className="inline-block rounded-chip border border-white/15 bg-white/5 px-3 py-1 text-[11px] text-ink-muted">
                        Point estimates, not classified
                      </span>
                      <div className="max-h-[240px] space-y-2 overflow-auto">
                        {result.arc_estimates.map((a, i) => (
                          <div key={i} className="glass-panel min-w-0 p-3 text-[12px]">
                            <div className="font-mono-num text-ink-muted [overflow-wrap:anywhere]">
                              ({a.price_1}, {a.quantity_1}) ↔ ({a.price_2}, {a.quantity_2})
                            </div>
                            <div className="font-mono-num mt-1 text-[14px] font-semibold text-accent [overflow-wrap:anywhere]">
                              {a.display_arc_elasticity ?? a.arc_elasticity}
                            </div>
                            <div className="font-mono-num mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                              Exact: {a.arc_elasticity}
                            </div>
                          </div>
                        ))}
                      </div>
                    </Tabs.Content>
                  </Tabs.Root>
                )}

                <button
                  type="button"
                  onClick={() => exportElasticityJson(result)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3.5 text-[12px] hover:border-accent/40"
                >
                  <Download className="h-3.5 w-3.5 text-accent" /> Export JSON
                </button>
              </GlassPanel>
            </div>
          </div>
        )}
      </DelayedSkeleton>
    </div>
  );
}
