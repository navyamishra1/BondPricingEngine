import { useEffect, useState } from "react";
import { Download, Play, Search, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAppContext } from "../../app/AppContext";
import { ConfirmDialog, GlassPanel } from "../../components/Primitives";
import { apiClient } from "../../lib/api";
import type { BatchJobResponse, BatchResultsPage, BatchValidateResponse } from "../../lib/types";
import portfolioDemoCsv from "../../../../../data/sample/ui_demo/portfolio_demo.csv?raw";

export function PortfolioPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { bumpBatchRuns } = useAppContext();

  const [file, setFile] = useState<File | null>(null);
  const [workers, setWorkers] = useState<1 | 2 | 4>(1);
  const [validation, setValidation] = useState<BatchValidateResponse | null>(null);
  const [validating, setValidating] = useState(false);
  const [running, setRunning] = useState(false);
  const [confirmRunOpen, setConfirmRunOpen] = useState(false);

  const [job, setJob] = useState<BatchJobResponse | null>(null);
  const [resultsPage, setResultsPage] = useState<BatchResultsPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OK" | "ERROR">("ALL");
  const [sortBy, setSortBy] = useState("row_index");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [search, setSearch] = useState("");
  const [expandedRow, setExpandedRow] = useState<number | null>(null);

  const validateFile = async (selected: File) => {
    setFile(selected);
    setValidation(null);
    setJob(null);
    setResultsPage(null);
    setValidating(true);
    try {
      const res = await apiClient.validateBatchFile(selected);
      setValidation(res);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setValidating(false);
    }
  };

  const loadDemoPortfolio = () => {
    const demoFile = new File([portfolioDemoCsv], "portfolio_demo.csv", { type: "text/csv" });
    void validateFile(demoFile);
    toast.info("Loaded seeded synthetic mixed portfolio (18 valid, 2 invalid rows)");
  };

  const executeBatch = async () => {
    if (!file) return;
    setRunning(true);
    try {
      const created = await apiClient.runBatchFile(file, workers);
      setJob(created);
      setOffset(0);
      bumpBatchRuns();
      const firstPage = await apiClient.getBatchResults(created.job_id, {
        offset: 0,
        limit: 50,
        statusFilter,
        sortBy,
        sortDir,
        search,
      });
      setResultsPage(firstPage);
      toast.success(
        `Batch complete: ${created.counts.succeeded} OK, ${created.counts.failed} failed (${created.duration_ms} ms)`,
      );
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (!job?.job_id) return;
    void apiClient
      .getBatchResults(job.job_id, {
        offset,
        limit: 50,
        statusFilter,
        sortBy,
        sortDir,
        search,
      })
      .then(setResultsPage)
      .catch((err) => toast.error((err as Error).message));
  }, [job?.job_id, offset, statusFilter, sortBy, sortDir, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h1 className="text-[28px] font-semibold text-ink-primary">Portfolio Batch Processing</h1>
            <p className="text-[13px] text-ink-muted">
              Deterministic Decimal50 validation, multi-worker pricing, and full failure reporting
            </p>
          </div>
        ) : (
          <div className="text-[13px] text-ink-muted">
            Deterministic Decimal50 validation, multi-worker pricing, and full failure reporting
          </div>
        )}
        <button
          type="button"
          onClick={loadDemoPortfolio}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-accent/35 bg-accent/10 px-4 text-[13px] font-medium text-accent hover:bg-accent/20"
        >
          <Sparkles className="h-4 w-4" /> Load Synthetic Portfolio
        </button>
      </div>

      <GlassPanel className="space-y-4">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void validateFile(f);
          }}
          className="flex flex-col items-center justify-center rounded-panel border border-dashed border-white/20 bg-bg-primary/50 p-6 text-center"
        >
          <Upload className="mb-2 h-6 w-6 text-accent" />
          <p className="text-[13px] text-ink-primary">
            {file ? `Uploaded: ${file.name}` : "Drag and drop CSV or JSON portfolio"}
          </p>
          <p className="mt-1 text-[11px] text-ink-muted">Maximum upload size: 10 MiB</p>
          <label className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center rounded-control border border-white/15 bg-white/5 px-4 text-[12px] font-medium hover:border-accent/40">
            Choose File
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void validateFile(f);
              }}
            />
          </label>
        </div>

        {validating && <p className="text-[13px] text-ink-muted">Validating rows via backend...</p>}

        {validation && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="glass-panel p-4">
                <div className="section-label">Valid</div>
                <div className="font-mono-num mt-1 text-[28px] font-semibold text-semantic-positive">
                  {validation.valid_count}
                </div>
              </div>
              <div className="glass-panel p-4">
                <div className="section-label">Invalid</div>
                <div className="font-mono-num mt-1 text-[28px] font-semibold text-semantic-danger">
                  {validation.invalid_count}
                </div>
              </div>
              <div className="glass-panel p-4">
                <div className="section-label">Total</div>
                <div className="font-mono-num mt-1 text-[28px] font-semibold">{validation.total_count}</div>
              </div>
            </div>

            {validation.invalid_rows.length > 0 && (
              <div className="glass-panel border-semantic-danger/40 p-4">
                <div className="section-label mb-2 text-semantic-danger">Invalid rows detected</div>
                <div tabIndex={0} aria-label="Invalid portfolio rows" className="max-h-[160px] space-y-1.5 overflow-auto text-[12px]">
                  {validation.invalid_rows.map((r) => (
                    <div key={r.row_index} className="font-mono-num text-ink-primary">
                      Row {r.row_index} ({r.isin}): [{r.code}] {r.message}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div tabIndex={0} aria-label="Portfolio CSV preview" className="max-h-[200px] overflow-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-white/10 text-ink-muted">
                    <th className="py-2 pr-3">Row</th>
                    <th className="py-2 pr-3">ISIN</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {validation.preview_rows.map((r) => (
                    <tr key={r.row_index} className="border-b border-white/5">
                      <td className="font-mono-num py-1.5 pr-3">{r.row_index}</td>
                      <td className="font-mono-num py-1.5 pr-3">{r.isin}</td>
                      <td className="py-1.5 pr-3">{r.status}</td>
                      <td className="py-1.5 text-ink-muted">
                        {r.error ?? `${r.quote_type} ${r.quote_value}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <label htmlFor="pf-workers" className="text-[12px] text-ink-muted">
                  Workers:
                </label>
                <select
                  id="pf-workers"
                  value={workers}
                  onChange={(e) => setWorkers(parseInt(e.target.value, 10) as 1 | 2 | 4)}
                  className="min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                >
                  <option value={1}>1 worker</option>
                  <option value={2}>2 workers</option>
                  <option value={4}>4 workers</option>
                </select>
              </div>
              <button
                type="button"
                disabled={validation.valid_count === 0 || running}
                onClick={() => setConfirmRunOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-control bg-accent px-5 text-[13px] font-semibold text-bg-primary disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                {running ? "Processing..." : "Run pricing"}
              </button>
            </div>
          </div>
        )}
      </GlassPanel>

      {running && (
        <GlassPanel>
          <div className="section-label mb-2">Processing batch (backend progress unavailable)</div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div className="skeleton-shimmer h-full w-full" />
          </div>
        </GlassPanel>
      )}

      {job && resultsPage && (
        <GlassPanel className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold">Batch Results ({job.counts.succeeded} OK, {job.counts.failed} Error)</h2>
              <p className="font-mono-num text-[12px] text-ink-muted">
                Job {job.job_id.slice(0, 8)} · Server elapsed {job.duration_ms} ms
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/v1/batch/${encodeURIComponent(job.job_id)}/export?fmt=csv`}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
              >
                <Download className="h-3.5 w-3.5 text-accent" /> Export CSV (All)
              </a>
              <a
                href={`/api/v1/batch/${encodeURIComponent(job.job_id)}/export?fmt=json`}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[12px] hover:border-accent/40"
              >
                <Download className="h-3.5 w-3.5 text-accent" /> Export JSON (All)
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-3 h-4 w-4 text-ink-muted" />
              <input
                type="text"
                aria-label="Search batch results"
                placeholder="Search ISIN or error..."
                value={search}
                onChange={(e) => {
                  setOffset(0);
                  setSearch(e.target.value);
                }}
                className="w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary pl-9 pr-3 text-[13px]"
              />
            </div>
            <select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value as "ALL" | "OK" | "ERROR");
              }}
              className="min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
            >
              <option value="ALL">All</option>
              <option value="OK">OK</option>
              <option value="ERROR">Error</option>
            </select>
            <select
              aria-label="Sort field"
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [by, dir] = e.target.value.split(":");
                setSortBy(by);
                setSortDir(dir as "asc" | "desc");
              }}
              className="min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
            >
              <option value="row_index:asc">Row Asc</option>
              <option value="isin:asc">ISIN Asc</option>
              <option value="clean_price_per_100:desc">Clean Price Desc</option>
              <option value="yield_percent:desc">Yield Desc</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-white/10 text-ink-muted">
                  <th className="py-2 pr-3">Instrument</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Clean / 100</th>
                  <th className="py-2 pr-3">Dirty / 100</th>
                  <th className="py-2 pr-3">Accrued / 100</th>
                  <th className="py-2 pr-3">Yield (%)</th>
                  <th className="py-2 pr-3">Error code</th>
                  <th className="py-2">Error message</th>
                </tr>
              </thead>
              <tbody>
                {resultsPage.rows.map((r) => (
                  <>
                    <tr
                      key={r.row_index}
                      onClick={() =>
                        setExpandedRow(expandedRow === r.row_index ? null : r.row_index)
                      }
                      className={`border-b border-white/5 ${
                        r.status === "ERROR"
                          ? "cursor-pointer border-l-[3px] border-l-semantic-danger bg-semantic-danger/5"
                          : ""
                      }`}
                    >
                      <td className="font-mono-num py-2 pl-2 pr-3">{r.isin}</td>
                      <td className="py-2 pr-3">{r.status}</td>
                      <td className="font-mono-num py-2 pr-3">{r.clean_price_per_100 ?? "—"}</td>
                      <td className="font-mono-num py-2 pr-3">{r.dirty_price_per_100 ?? "—"}</td>
                      <td className="font-mono-num py-2 pr-3">{r.accrued_per_100 ?? "—"}</td>
                      <td className="font-mono-num py-2 pr-3">{r.yield_percent ? `${r.yield_percent}%` : "—"}</td>
                      <td className="font-mono-num py-2 pr-3 text-semantic-danger">{r.error_code ?? "—"}</td>
                      <td className="py-2 text-ink-muted">{r.error_message ?? "—"}</td>
                    </tr>
                    {expandedRow === r.row_index && r.status === "ERROR" && (
                      <tr key={`${r.row_index}-err`} className="bg-semantic-danger/10">
                        <td colSpan={8} className="p-3 font-mono-num text-[11px]">
                          Fields: {JSON.stringify(r.fields)}
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-[12px] text-ink-muted">
            <span>
              Showing {offset + 1}–{offset + resultsPage.rows.length} of {resultsPage.total_filtered}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(offset >= 50 ? offset - 50 : 0)}
                className="min-h-[34px] rounded-control border border-white/15 px-3 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={offset + 50 >= resultsPage.total_filtered}
                onClick={() => setOffset(offset + 50)}
                className="min-h-[34px] rounded-control border border-white/15 px-3 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </GlassPanel>
      )}

      <ConfirmDialog
        open={confirmRunOpen}
        onOpenChange={setConfirmRunOpen}
        title="Run batch portfolio pricing?"
        description={`This will price ${validation?.valid_count ?? 0} valid instrument(s) using ${workers} worker(s). ${validation?.invalid_count ?? 0} invalid row(s) will be preserved and reported with backend error codes.`}
        confirmLabel="Run pricing"
        onConfirm={() => void executeBatch()}
      />
    </div>
  );
}
