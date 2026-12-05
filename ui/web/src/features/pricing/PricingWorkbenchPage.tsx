import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Switch from "@radix-ui/react-switch";
import { Check, ChevronDown, Download, HelpCircle, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAppContext } from "../../app/AppContext";
import {
  CashAmountDisplay,
  CollapsibleSection,
  ConfirmDialog,
  CopyButton,
  DelayedSkeleton,
  EmptyState,
  FieldError,
  GlassPanel,
  PricePer100Display,
  SegmentedControl,
} from "../../components/Primitives";
import { apiClient, ApiClientError } from "../../lib/api";
import { exportPriceCsv, exportPriceJson } from "../../lib/exporters";
import type { PriceRequestPayload, PriceResponse, RiskResponse } from "../../lib/types";
import syntheticExample from "../../../../../data/sample/ui_demo/pricing_demo.json";

const DECIMAL_SYNTAX = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

function defaultRequest(): PriceRequestPayload {
  return {
    term_sheet: {
      isin: "IN0020250019",
      bond_type: "FIXED_BULLET",
      currency: "INR",
      face_value: "100000",
      coupon_rate: "7.25",
      coupon_rate_unit: "PERCENT",
      frequency: 2,
      day_count: "ACT/ACT_ICMA",
      issue_date: "2025-01-15",
      maturity_date: "2035-01-15",
      end_of_month: true,
    },
    settlement: {
      mode: "EXPLICIT",
      settlement_date: "2025-04-15",
      trade_date: "2025-04-14",
      t_plus: 1,
      business_day_convention: "MODIFIED_FOLLOWING",
      calendar_mode: "WEEKEND",
      custom_calendar: null,
    },
    quote: {
      quote_type: "YIELD",
      value: "6.80",
      yield_unit: "PERCENT",
      compounding: "PERIODIC",
      compounding_freq: null,
    },
    cash_mode: {
      enabled: false,
      trade_nominal: "100000",
      rounding_dp: null,
      rounding_mode: null,
    },
  };
}

export function PricingWorkbenchPage() {
  const {
    meta,
    draftRequest,
    setDraftRequest,
    recordCalculation,
    setLastError,
    openAssistantWithTopic,
    workbenchMode,
  } = useAppContext();

  const [form, setForm] = useState<PriceRequestPayload>(() => {
    const base = draftRequest ?? defaultRequest();
    return {
      ...base,
      quote: { ...base.quote, quote_type: workbenchMode },
    };
  });
  const [dirty, setDirty] = useState(false);
  const [syntheticBanner, setSyntheticBanner] = useState(false);
  const [customCalOpen, setCustomCalOpen] = useState(false);
  const [calName, setCalName] = useState("CUSTOM_HOLIDAYS");
  const [calProv, setCalProv] = useState("");
  const [calDatesText, setCalDatesText] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [syntacticErrors, setSyntacticErrors] = useState<Record<string, string>>({});
  const [backendError, setBackendError] = useState<ApiClientError | null>(null);
  const [result, setResult] = useState<PriceResponse | null>(null);
  const [riskResult, setRiskResult] = useState<RiskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [calcState, setCalcState] = useState<"idle" | "success" | "error">("idle");

  useEffect(() => {
    if (draftRequest) {
      setForm(draftRequest);
      setDraftRequest(null);
      setDirty(false);
    }
  }, [draftRequest, setDraftRequest]);

  const updateForm = (updater: (prev: PriceRequestPayload) => PriceRequestPayload) => {
    setDirty(true);
    setForm(updater);
  };

  const checkDecimalSyntax = (field: string, val: string) => {
    setSyntacticErrors((prev) => {
      const next = { ...prev };
      if (!val.trim()) next[field] = "Value is required.";
      else if (!DECIMAL_SYNTAX.test(val.trim())) next[field] = "Enter a valid decimal string.";
      else delete next[field];
      return next;
    });
  };

  const fieldErrorFor = (path: string): string | undefined => {
    if (syntacticErrors[path]) return syntacticErrors[path];
    if (!backendError) return undefined;
    const hit = backendError.fields.find((f) => f.path === path || f.path.endsWith(`.${path}`));
    return hit?.message;
  };

  const handleCalculate = async (ev?: React.FormEvent) => {
    ev?.preventDefault();
    setLoading(true);
    setBackendError(null);
    setCalcState("idle");

    try {
      const payloadToSend: PriceRequestPayload = {
        ...form,
        term_sheet: {
          ...form.term_sheet,
          coupon_rate: form.term_sheet.bond_type === "ZERO_COUPON" ? "0" : form.term_sheet.coupon_rate,
          frequency: form.term_sheet.bond_type === "ZERO_COUPON" ? 0 : form.term_sheet.frequency,
        },
      };
      const [priceRes, riskRes] = await Promise.all([
        apiClient.priceBond(payloadToSend),
        apiClient.getRisk({
          term_sheet: payloadToSend.term_sheet,
          settlement: payloadToSend.settlement,
          quote: payloadToSend.quote,
        }),
      ]);
      setResult(priceRes);
      setRiskResult(riskRes);
      setLastError(null);
      setCalcState("success");
      setTimeout(() => setCalcState("idle"), 900);
      recordCalculation({
        id: `${Date.now()}`,
        timestamp: new Date().toISOString(),
        isin: priceRes.isin,
        clean_price_per_100: priceRes.price_per_100.clean.exact,
        dirty_price_per_100: priceRes.price_per_100.dirty.exact,
        yield_percent: priceRes.yield.percent,
        duration_ms: priceRes.duration_ms,
        status: "OK",
        request: payloadToSend,
        response: priceRes,
        risk: riskRes,
      });
    } catch (err) {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError(500, { code: "CLIENT_ERROR", message: String(err), fields: [] });
      setBackendError(apiErr);
      setLastError(apiErr);
      setCalcState("error");
      toast.error(apiErr.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        void handleCalculate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const isZero = form.term_sheet.bond_type === "ZERO_COUPON";
  const instrumentTypes = meta?.supported_instrument_types ?? ["FIXED_BULLET", "ZERO_COUPON"];
  const dayCounts = meta?.supported_day_counts ?? ["ACT/ACT_ICMA"];
  const bdcs = meta?.supported_business_day_conventions ?? ["MODIFIED_FOLLOWING"];
  const freqs = (meta?.supported_frequencies ?? [{ value: 2, name: "SEMI_ANNUAL" }]).filter(
    (f) => f.value !== 0,
  );
  const rateUnits = meta?.rate_units ?? [{ value: "PERCENT" as const, label: "Percent (%)" }];
  const compoundingOpts = meta?.supported_compounding ?? ["PERIODIC", "CONTINUOUS", "SIMPLE"];
  const roundingDps = meta?.rounding_options.decimal_places ?? [2, 4, 6];
  const roundingModes = meta?.rounding_options.modes ?? [
    { value: "HALF_EVEN" as const, label: "Round Half-to-Even (Banker's)" },
  ];

  const unitLabel =
    rateUnits.find((u) => u.value === form.term_sheet.coupon_rate_unit)?.label ??
    form.term_sheet.coupon_rate_unit;

  const instrumentComplete = Boolean(
    form.term_sheet.isin && form.term_sheet.face_value && form.term_sheet.issue_date && form.term_sheet.maturity_date,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-semibold text-ink-primary">Pricing Workbench</h1>
          <p className="text-[13px] text-ink-muted">
            Tier 1 Decimal50 deterministic pricing and yield solving
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const ex = syntheticExample;
              setForm({
                term_sheet: {
                  ...ex.term_sheet,
                  coupon_rate_unit: ex.term_sheet.coupon_rate_unit as "PERCENT",
                },
                settlement: {
                  ...ex.settlement,
                  mode: ex.settlement.mode as "EXPLICIT",
                  calendar_mode: ex.settlement.calendar_mode as "WEEKEND",
                  trade_date: "2025-04-14",
                  t_plus: 1,
                },
                quote: {
                  ...ex.quote,
                  quote_type: ex.quote.quote_type as "YIELD",
                  yield_unit: ex.quote.yield_unit as "PERCENT",
                  compounding: ex.quote.compounding as "PERIODIC",
                },
                cash_mode: { enabled: false, trade_nominal: "100000", rounding_dp: null, rounding_mode: null },
              });
              setSyntheticBanner(true);
              setDirty(true);
              toast.info("Loaded seeded synthetic demonstration bond");
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-accent/35 bg-accent/10 px-3.5 text-[13px] font-medium text-accent hover:bg-accent/20"
          >
            <Sparkles className="h-4 w-4" /> Load Synthetic Example
          </button>
          <button
            type="button"
            onClick={() => {
              if (dirty) setConfirmResetOpen(true);
              else {
                setForm(defaultRequest());
                setSyntheticBanner(false);
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control border border-white/15 px-3.5 text-[13px] font-medium text-ink-primary hover:bg-white/5"
          >
            <RotateCcw className="h-4 w-4" /> Reset Inputs
          </button>
        </div>
      </div>

      {syntheticBanner && (
        <div className="rounded-control border border-semantic-warning/40 bg-semantic-warning/10 px-4 py-2 text-[12px] text-semantic-warning">
          Synthetic demonstration data (generated deterministically with seed=42).
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: 5/12 Inputs */}
        <form onSubmit={handleCalculate} className="space-y-4 lg:col-span-5 min-w-0">
          <CollapsibleSection title="1. Instrument" complete={instrumentComplete}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="wb-isin" className="block text-[12px] text-ink-muted">
                  Bond identifier
                </label>
                <input
                  id="wb-isin"
                  type="text"
                  value={form.term_sheet.isin}
                  onChange={(e) =>
                    updateForm((p) => ({ ...p, term_sheet: { ...p.term_sheet, isin: e.target.value } }))
                  }
                  aria-invalid={Boolean(fieldErrorFor("isin"))}
                  aria-describedby="err-isin"
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
                <FieldError id="err-isin" message={fieldErrorFor("isin")} />
              </div>

              <div>
                <label htmlFor="wb-bond-type" className="block text-[12px] text-ink-muted">
                  Instrument type
                </label>
                <select
                  id="wb-bond-type"
                  value={form.term_sheet.bond_type}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, bond_type: e.target.value },
                    }))
                  }
                  className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                >
                  {instrumentTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="wb-currency" className="block text-[12px] text-ink-muted">
                  Currency (3-letter ISO)
                </label>
                <input
                  id="wb-currency"
                  type="text"
                  maxLength={3}
                  value={form.term_sheet.currency}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, currency: e.target.value.toUpperCase() },
                    }))
                  }
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
              </div>

              <div>
                <label htmlFor="wb-face" className="block text-[12px] text-ink-muted">
                  Face value
                </label>
                <input
                  id="wb-face"
                  type="text"
                  value={form.term_sheet.face_value}
                  onBlur={() => checkDecimalSyntax("face_value", form.term_sheet.face_value)}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, face_value: e.target.value },
                    }))
                  }
                  aria-invalid={Boolean(fieldErrorFor("face_value"))}
                  aria-describedby="err-face"
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
                <FieldError id="err-face" message={fieldErrorFor("face_value")} />
              </div>

              {!isZero && (
                <>
                  <div className="sm:col-span-2">
                    <label htmlFor="wb-cpn" className="block text-[12px] text-ink-muted">
                      Coupon rate
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="wb-cpn"
                        type="text"
                        value={form.term_sheet.coupon_rate}
                        onBlur={() => checkDecimalSyntax("coupon_rate", form.term_sheet.coupon_rate)}
                        onChange={(e) =>
                          updateForm((p) => ({
                            ...p,
                            term_sheet: { ...p.term_sheet, coupon_rate: e.target.value },
                          }))
                        }
                        aria-invalid={Boolean(fieldErrorFor("coupon_rate"))}
                        aria-describedby="err-cpn"
                        className="font-mono-num flex-1 min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                      />
                      <select
                        aria-label="Coupon rate unit"
                        value={form.term_sheet.coupon_rate_unit}
                        onChange={(e) =>
                          updateForm((p) => ({
                            ...p,
                            term_sheet: {
                              ...p.term_sheet,
                              coupon_rate_unit: e.target.value as "FRACTION" | "PERCENT" | "BPS",
                            },
                          }))
                        }
                        className="min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-2.5 text-[12px]"
                      >
                        {rateUnits.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.value}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-muted">Selected unit: {unitLabel}</p>
                    <FieldError id="err-cpn" message={fieldErrorFor("coupon_rate")} />
                  </div>

                  <div>
                    <label htmlFor="wb-freq" className="block text-[12px] text-ink-muted">
                      Coupon frequency
                    </label>
                    <select
                      id="wb-freq"
                      value={form.term_sheet.frequency}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          term_sheet: { ...p.term_sheet, frequency: parseInt(e.target.value, 10) },
                        }))
                      }
                      className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    >
                      {freqs.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label htmlFor="wb-dc" className="block text-[12px] text-ink-muted">
                  Day-count convention
                </label>
                <select
                  id="wb-dc"
                  value={form.term_sheet.day_count}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, day_count: e.target.value },
                    }))
                  }
                  className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                >
                  {dayCounts.map((dc) => (
                    <option key={dc} value={dc}>
                      {dc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="wb-issue" className="block text-[12px] text-ink-muted">
                  Issue date
                </label>
                <input
                  id="wb-issue"
                  type="date"
                  value={form.term_sheet.issue_date}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, issue_date: e.target.value },
                    }))
                  }
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
              </div>

              <div>
                <label htmlFor="wb-maturity" className="block text-[12px] text-ink-muted">
                  Maturity date
                </label>
                <input
                  id="wb-maturity"
                  type="date"
                  value={form.term_sheet.maturity_date}
                  onChange={(e) =>
                    updateForm((p) => ({
                      ...p,
                      term_sheet: { ...p.term_sheet, maturity_date: e.target.value },
                    }))
                  }
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="2. Settlement" complete>
            <div className="space-y-3">
              <SegmentedControl
                name="settlement-mode"
                value={form.settlement.mode}
                onChange={(m) => updateForm((p) => ({ ...p, settlement: { ...p.settlement, mode: m } }))}
                options={[
                  { value: "EXPLICIT", label: "Explicit date" },
                  { value: "T_PLUS", label: "T+n" },
                ]}
              />

              {form.settlement.mode === "EXPLICIT" ? (
                <div>
                  <label htmlFor="wb-settle-date" className="block text-[12px] text-ink-muted">
                    Settlement date
                  </label>
                  <input
                    id="wb-settle-date"
                    type="date"
                    value={form.settlement.settlement_date ?? ""}
                    onChange={(e) =>
                      updateForm((p) => ({
                        ...p,
                        settlement: { ...p.settlement, settlement_date: e.target.value },
                      }))
                    }
                    className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  />
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="wb-trade-date" className="block text-[12px] text-ink-muted">
                      Trade date
                    </label>
                    <input
                      id="wb-trade-date"
                      type="date"
                      value={form.settlement.trade_date ?? form.term_sheet.issue_date}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          settlement: { ...p.settlement, trade_date: e.target.value },
                        }))
                      }
                      className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="wb-tplus" className="block text-[12px] text-ink-muted">
                      T+n business days
                    </label>
                    <select
                      id="wb-tplus"
                      value={form.settlement.t_plus ?? 1}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          settlement: { ...p.settlement, t_plus: parseInt(e.target.value, 10) },
                        }))
                      }
                      className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    >
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          T+{n}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wb-bdc" className="block text-[12px] text-ink-muted">
                    Business-day convention
                  </label>
                  <select
                    id="wb-bdc"
                    value={form.settlement.business_day_convention}
                    onChange={(e) =>
                      updateForm((p) => ({
                        ...p,
                        settlement: { ...p.settlement, business_day_convention: e.target.value },
                      }))
                    }
                    className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  >
                    {bdcs.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="wb-cal-mode" className="block text-[12px] text-ink-muted">
                    Calendar
                  </label>
                  <select
                    id="wb-cal-mode"
                    value={form.settlement.calendar_mode}
                    onChange={(e) => {
                      const val = e.target.value as "WEEKEND" | "CUSTOM";
                      if (val === "CUSTOM") setCustomCalOpen(true);
                      else
                        updateForm((p) => ({
                          ...p,
                          settlement: { ...p.settlement, calendar_mode: "WEEKEND", custom_calendar: null },
                        }));
                    }}
                    className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  >
                    <option value="WEEKEND">Weekends only (Sat/Sun)</option>
                    <option value="CUSTOM">Custom holiday list</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label htmlFor="wb-eom" className="text-[13px] text-ink-primary">
                  Preserve End-of-Month (EOM)
                </label>
                <Switch.Root
                  id="wb-eom"
                  checked={form.term_sheet.end_of_month}
                  onCheckedChange={(chk) =>
                    updateForm((p) => ({ ...p, term_sheet: { ...p.term_sheet, end_of_month: chk } }))
                  }
                  className="relative h-6 w-11 rounded-full bg-white/15 transition data-[state=checked]:bg-accent"
                >
                  <Switch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white transition data-[state=checked]:translate-x-5" />
                </Switch.Root>
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="3. Market quote" complete={Boolean(form.quote.value)}>
            <div className="space-y-3">
              <SegmentedControl
                name="quote-type"
                value={form.quote.quote_type}
                onChange={(qt) => updateForm((p) => ({ ...p, quote: { ...p.quote, quote_type: qt } }))}
                options={[
                  { value: "CLEAN_PRICE", label: "Clean price" },
                  { value: "DIRTY_PRICE", label: "Dirty price" },
                  { value: "YIELD", label: "Yield" },
                ]}
              />

              <div>
                <label htmlFor="wb-quote-val" className="block text-[12px] text-ink-muted">
                  {form.quote.quote_type === "YIELD"
                    ? "Yield quote"
                    : form.quote.quote_type === "CLEAN_PRICE"
                      ? "Clean price quote"
                      : "Dirty price quote"}
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="wb-quote-val"
                    type="text"
                    value={form.quote.value}
                    onBlur={() => checkDecimalSyntax("quote_value", form.quote.value)}
                    onChange={(e) =>
                      updateForm((p) => ({ ...p, quote: { ...p.quote, value: e.target.value } }))
                    }
                    aria-invalid={Boolean(fieldErrorFor("quote_value"))}
                    aria-describedby="err-quote"
                    className="font-mono-num flex-1 min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  />
                  {form.quote.quote_type === "YIELD" && (
                    <select
                      aria-label="Yield unit"
                      value={form.quote.yield_unit}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          quote: {
                            ...p.quote,
                            yield_unit: e.target.value as "FRACTION" | "PERCENT" | "BPS",
                          },
                        }))
                      }
                      className="min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-2.5 text-[12px]"
                    >
                      {rateUnits.map((u) => (
                        <option key={u.value} value={u.value}>
                          {u.value}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {form.quote.quote_type !== "YIELD" && (
                  <p className="mt-1 text-[11px] text-ink-muted">Per 100 of outstanding face</p>
                )}
                <FieldError id="err-quote" message={fieldErrorFor("quote_value")} />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wb-compounding" className="block text-[12px] text-ink-muted">
                    Compounding convention
                  </label>
                  <select
                    id="wb-compounding"
                    value={form.quote.compounding}
                    onChange={(e) =>
                      updateForm((p) => ({
                        ...p,
                        quote: {
                          ...p.quote,
                          compounding: e.target.value as "PERIODIC" | "CONTINUOUS" | "SIMPLE",
                        },
                      }))
                    }
                    className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                  >
                    {compoundingOpts.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {isZero && (
                  <div>
                    <label htmlFor="wb-zero-freq" className="block text-[12px] text-ink-muted">
                      Compounding frequency
                    </label>
                    <select
                      id="wb-zero-freq"
                      value={form.quote.compounding_freq ?? 2}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          quote: { ...p.quote, compounding_freq: parseInt(e.target.value, 10) },
                        }))
                      }
                      className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    >
                      <option value={1}>ANNUAL (1)</option>
                      <option value={2}>SEMI_ANNUAL (2)</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="4. Cash mode" defaultOpen={false} complete>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label htmlFor="wb-cash-switch" className="text-[13px] text-ink-primary">
                  Compute settlement consideration
                </label>
                <Switch.Root
                  id="wb-cash-switch"
                  checked={form.cash_mode.enabled}
                  onCheckedChange={(chk) =>
                    updateForm((p) => ({
                      ...p,
                      cash_mode: {
                        ...p.cash_mode,
                        enabled: chk,
                        rounding_dp: chk ? p.cash_mode.rounding_dp ?? roundingDps[1] ?? 2 : null,
                        rounding_mode: chk ? p.cash_mode.rounding_mode ?? roundingModes[0].value : null,
                      },
                    }))
                  }
                  className="relative h-6 w-11 rounded-full bg-white/15 transition data-[state=checked]:bg-accent"
                >
                  <Switch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white transition data-[state=checked]:translate-x-5" />
                </Switch.Root>
              </div>

              {form.cash_mode.enabled && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="wb-nominal" className="block text-[12px] text-ink-muted">
                      Trade nominal
                    </label>
                    <input
                      id="wb-nominal"
                      type="text"
                      value={form.cash_mode.trade_nominal ?? ""}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          cash_mode: { ...p.cash_mode, trade_nominal: e.target.value },
                        }))
                      }
                      className="font-mono-num mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="wb-round-dp" className="block text-[12px] text-ink-muted">
                      Decimal places
                    </label>
                    <select
                      id="wb-round-dp"
                      value={form.cash_mode.rounding_dp ?? ""}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          cash_mode: { ...p.cash_mode, rounding_dp: parseInt(e.target.value, 10) },
                        }))
                      }
                      className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    >
                      {roundingDps.map((dp) => (
                        <option key={dp} value={dp}>
                          {dp} dp
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="wb-round-mode" className="block text-[12px] text-ink-muted">
                      Rounding mode
                    </label>
                    <select
                      id="wb-round-mode"
                      value={form.cash_mode.rounding_mode ?? ""}
                      onChange={(e) =>
                        updateForm((p) => ({
                          ...p,
                          cash_mode: {
                            ...p.cash_mode,
                            rounding_mode: e.target.value as "HALF_EVEN" | "HALF_UP",
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-[40px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                    >
                      {roundingModes.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </CollapsibleSection>

          <div className="sticky bottom-16 z-20 pt-2 md:static">
            <button
              type="submit"
              disabled={loading}
              className={`inline-flex w-full min-h-[46px] items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-semibold text-bg-primary shadow-[0_0_24px_rgba(66,217,255,0.2)] transition active:scale-[0.98] disabled:opacity-70 ${
                calcState === "error" ? "animate-shake-once" : ""
              }`}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Calculating
                </>
              ) : calcState === "success" ? (
                <>
                  <Check className="h-4 w-4" />
                  Calculated
                </>
              ) : (
                "Calculate Price"
              )}
            </button>
          </div>
        </form>

        {/* Right Column: 7/12 Results */}
        <div className="space-y-4 lg:col-span-7 min-w-0">
          {backendError && (
            <div
              role="alert"
              className="glass-panel border-semantic-danger/50 bg-semantic-danger/10 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-mono-num text-[12px] font-semibold text-semantic-danger">
                    {backendError.code}
                  </div>
                  <p className="mt-1 text-[14px] text-ink-primary">{backendError.message}</p>
                  {backendError.fields.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[12px] text-ink-muted">
                      {backendError.fields.map((f, i) => (
                        <li key={i} className="font-mono-num">
                          {f.path}: {f.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openAssistantWithTopic("input_rejected")}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-white/20 bg-white/5 px-3 text-[12px] font-medium text-ink-primary hover:border-accent/40"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-accent" />
                  Explain this error
                </button>
              </div>
            </div>
          )}

          <DelayedSkeleton loading={loading} className="h-[360px] w-full rounded-panel">
            {!result ? (
              <EmptyState
                title="Ready to price"
                description="Enter a bond and a quote, then calculate."
              />
            ) : (
              <div className="space-y-4">
                <PricePer100Display
                  hero
                  label="Clean Price (per 100)"
                  value={result.price_per_100.clean.rounded}
                  exact={result.price_per_100.clean.exact}
                />

                <div className="grid gap-4 sm:grid-cols-3 min-w-0">
                  <PricePer100Display
                    label="Dirty Price"
                    value={result.price_per_100.dirty.rounded}
                    exact={result.price_per_100.dirty.exact}
                  />
                  <PricePer100Display
                    label="Accrued Interest"
                    value={result.price_per_100.accrued.rounded}
                    exact={result.price_per_100.accrued.exact}
                  />
                  <div className="glass-panel min-w-0 max-w-full overflow-hidden p-4">
                    <div className="section-label break-words">Yield ({result.yield.compounding})</div>
                    <div className="mt-2 flex items-start justify-between gap-2 min-w-0">
                      <span className="font-mono-num min-w-0 flex-1 text-[17px] sm:text-[20px] font-semibold leading-snug text-ink-primary [overflow-wrap:anywhere]">
                        {result.yield.display_percent ?? result.yield.percent}%
                      </span>
                      <CopyButton value={result.yield.percent} label="Copy yield percent" />
                    </div>
                    {result.yield.display_percent && result.yield.display_percent !== result.yield.percent && (
                      <div className="mt-1.5 font-mono-num min-w-0 max-w-full text-[11.5px] sm:text-[12px] leading-relaxed text-ink-muted [overflow-wrap:anywhere]">
                        Exact: {result.yield.percent}%
                      </div>
                    )}
                    <div className="mt-1.5 flex items-start justify-between gap-2 min-w-0 font-mono-num text-[11.5px] sm:text-[12px] leading-relaxed text-ink-muted">
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        Fraction: {result.yield.fraction}
                      </span>
                      <CopyButton value={result.yield.fraction} label="Copy yield fraction" />
                    </div>
                  </div>
                </div>

                <GlassPanel>
                  <div className="section-label mb-3">Currency cash amounts</div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CashAmountDisplay
                      label="Accrued Cash"
                      value={result.cash_amount.accrued.rounded}
                      currency={result.cash_amount.accrued.currency}
                      exact={result.cash_amount.accrued.exact}
                    />
                    <CashAmountDisplay
                      label="Clean Cash"
                      value={result.cash_amount.clean.rounded}
                      currency={result.cash_amount.clean.currency}
                      exact={result.cash_amount.clean.exact}
                    />
                    <CashAmountDisplay
                      label="Dirty Cash"
                      value={result.cash_amount.dirty.rounded}
                      currency={result.cash_amount.dirty.currency}
                      exact={result.cash_amount.dirty.exact}
                    />
                    {result.settlement_consideration ? (
                      <CashAmountDisplay
                        label="Settlement Consideration"
                        value={result.settlement_consideration.rounded}
                        currency={result.settlement_consideration.currency}
                        exact={result.settlement_consideration.exact}
                      />
                    ) : (
                      <div className="glass-panel flex items-center p-4 text-[13px] text-ink-muted">
                        Enable Cash mode in Section 4 to compute rounded settlement consideration.
                      </div>
                    )}
                  </div>
                </GlassPanel>

                <div className="glass-panel p-4">
                  <button
                    type="button"
                    onClick={() => setDetailsOpen(!detailsOpen)}
                    aria-expanded={detailsOpen}
                    className="flex w-full min-h-[38px] items-center justify-between text-[14px] font-semibold text-ink-primary"
                  >
                    <span>Calculation Details</span>
                    <ChevronDown
                      className={`h-4 w-4 text-ink-muted transition-transform ${
                        detailsOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {detailsOpen && (
                    <dl className="mt-3 grid gap-2 border-t border-white/10 pt-3 text-[12px] sm:grid-cols-2">
                      <div>
                        <dt className="text-ink-muted">Settlement date</dt>
                        <dd className="font-mono-num">{result.settlement_date}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-muted">Rounding policy</dt>
                        <dd className="font-mono-num">{result.details.rounding_policy}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-muted">Previous coupon date</dt>
                        <dd className="font-mono-num">{result.details.previous_coupon_date ?? "N/A"}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-muted">Next coupon date</dt>
                        <dd className="font-mono-num">{result.details.next_coupon_date ?? "N/A"}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-muted">Payment-date adjusted</dt>
                        <dd className="font-mono-num">{result.details.payment_date_adjusted ? "Yes" : "No"}</dd>
                      </div>
                      <div>
                        <dt className="text-ink-muted">Server duration / Engine SHA</dt>
                        <dd className="font-mono-num">
                          {result.duration_ms} ms · {result.git_sha.slice(0, 7)}
                        </dd>
                      </div>
                      {riskResult && (
                        <div className="sm:col-span-2">
                          <dt className="text-ink-muted">Applied conventions</dt>
                          <dd className="font-mono-num break-all">
                            {JSON.stringify(result.details.applied_conventions)}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => exportPriceJson(result)}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-control border border-white/15 px-4 text-[13px] font-medium hover:border-accent/40"
                  >
                    <Download className="h-4 w-4 text-accent" /> Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => exportPriceCsv(result)}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-control border border-white/15 px-4 text-[13px] font-medium hover:border-accent/40"
                  >
                    <Download className="h-4 w-4 text-accent" /> Export CSV
                  </button>
                </div>
              </div>
            )}
          </DelayedSkeleton>
        </div>
      </div>

      {/* Custom Holiday Dialog */}
      <Dialog.Root open={customCalOpen} onOpenChange={setCustomCalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-panel border border-white/15 bg-bg-solid p-6 shadow-2xl">
            <Dialog.Title className="text-[18px] font-semibold">Custom Holiday Calendar</Dialog.Title>
            <Dialog.Description className="mt-1 text-[13px] text-ink-muted">
              Provide explicit provenance and sorted unique ISO holiday dates (YYYY-MM-DD, one per line or comma-separated).
            </Dialog.Description>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="cal-name" className="block text-[12px] text-ink-muted">
                  Calendar name
                </label>
                <input
                  id="cal-name"
                  type="text"
                  value={calName}
                  onChange={(e) => setCalName(e.target.value)}
                  className="mt-1 w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
              </div>
              <div>
                <label htmlFor="cal-prov" className="block text-[12px] text-ink-muted">
                  Provenance (required)
                </label>
                <input
                  id="cal-prov"
                  type="text"
                  placeholder="e.g. RBI CCIL Official Circular 2025"
                  value={calProv}
                  onChange={(e) => setCalProv(e.target.value)}
                  className="mt-1 w-full min-h-[38px] rounded-control border border-white/15 bg-bg-primary px-3 text-[13px]"
                />
              </div>
              <div>
                <label htmlFor="cal-dates" className="block text-[12px] text-ink-muted">
                  ISO holiday dates
                </label>
                <textarea
                  id="cal-dates"
                  rows={4}
                  placeholder={"2025-01-26\n2025-08-15"}
                  value={calDatesText}
                  onChange={(e) => setCalDatesText(e.target.value)}
                  className="font-mono-num mt-1 w-full rounded-control border border-white/15 bg-bg-primary p-3 text-[13px]"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="min-h-[38px] rounded-control border border-white/15 px-4 text-[13px]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => {
                  const dates = calDatesText
                    .split(/[\s,]+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  updateForm((p) => ({
                    ...p,
                    settlement: {
                      ...p.settlement,
                      calendar_mode: "CUSTOM",
                      custom_calendar: { name: calName, provenance: calProv, holidays: dates },
                    },
                  }));
                  setCustomCalOpen(false);
                }}
                className="min-h-[38px] rounded-control bg-accent px-4 text-[13px] font-semibold text-bg-primary"
              >
                Apply Calendar
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Reset workbench inputs?"
        description="Your modified bond inputs will be restored to the default Tier 1 specification."
        confirmLabel="Reset"
        onConfirm={() => {
          setForm(defaultRequest());
          setDirty(false);
          setSyntheticBanner(false);
          setBackendError(null);
          setResult(null);
        }}
      />
    </div>
  );
}
