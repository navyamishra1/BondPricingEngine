import { describe, expect, it, vi, beforeEach } from "vitest";
import { ApiClientError } from "../src/lib/api";
import {
  explainBackendError,
  explainTopic,
  getAllKnownErrorCodes,
  type AssistantTopicId,
} from "../src/lib/assistantTemplates";
import {
  exportCashFlowsCsv,
  exportCashFlowsJson,
  exportElasticityJson,
  exportPriceCsv,
  exportPriceJson,
} from "../src/lib/exporters";
import { buildPlotSeries, toPlotCoord } from "../src/lib/renderGeometry";
import {
  clearSessionHistory,
  incrementBatchRunCount,
  loadActiveBond,
  loadBatchRunCount,
  loadSessionHistory,
  loadSidebarCollapsed,
  saveActiveBond,
  saveSessionHistory,
  saveSidebarCollapsed,
  type SessionCalculationEntry,
} from "../src/lib/session";
import type { CashFlowsResponse, ElasticityResponse, PriceResponse, RiskResponse } from "../src/lib/types";

const HIGH_PRECISION_CLEAN = "98.123456789012345678901234567890123456789012345678";
const HIGH_PRECISION_DIRTY = "100.246913578024691357802469135780246913578024691356";

const samplePrice: PriceResponse = {
  duration_ms: "1.23",
  git_sha: "3f6a19c",
  isin: "US9999000011",
  settlement_date: "2026-06-15",
  currency: "USD",
  price_per_100: {
    clean: { exact: HIGH_PRECISION_CLEAN, rounded: HIGH_PRECISION_CLEAN },
    dirty: { exact: HIGH_PRECISION_DIRTY, rounded: HIGH_PRECISION_DIRTY },
    accrued: {
      exact: "2.123456789012345678901234567890123456789012345678",
      rounded: "2.123456789012345678901234567890123456789012345678",
    },
  },
  cash_amount: {
    clean: { exact: "98123.4567890123456789", rounded: "98123.4567890123456789", currency: "USD" },
    dirty: { exact: "100246.9135780246913578", rounded: "100246.9135780246913578", currency: "USD" },
    accrued: { exact: "2123.4567890123456789", rounded: "2123.4567890123456789", currency: "USD" },
  },
  settlement_consideration: null,
  yield: {
    fraction: "0.0680000000",
    percent: "6.8000000000",
    compounding: "PERIODIC",
    unit: "PERCENT",
  },
  details: {
    previous_coupon_date: "2025-12-15",
    next_coupon_date: "2026-06-15",
    payment_date_adjusted: false,
    rounding_policy: "HALF_EVEN",
    applied_conventions: {},
  },
};

const sampleRisk: RiskResponse = {
  duration_ms: "2.10",
  git_sha: "3f6a19c",
  isin: "US9999000011",
  settlement_date: "2026-06-15",
  ytm_fraction: "0.068",
  ytm_percent: "6.80",
  macaulay_duration: "4.123456789",
  modified_duration: "3.987654321",
  dv01_per_100: "0.03997500",
  dv01_cash: { amount: "39.975", currency: "USD" },
  convexity: "21.45678901",
  risk_contribution_supported: false,
};

const sampleElasticity: ElasticityResponse = {
  duration_ms: "0.85",
  git_sha: "3f6a19c",
  sample_size: 6,
  fitted_line_supported: false,
  positive_elasticity_anomalous: false,
  observations: [],
  arc_estimates: [
    {
      price_1: "100",
      quantity_1: "50",
      price_2: "105",
      quantity_2: "40",
      arc_elasticity: "-1.45",
    },
  ],
  ols: {
    elasticity: "-1.52",
    intercept: "9.8",
    standard_error: "0.11",
    r_squared: "0.95",
    sample_size: 6,
    degrees_of_freedom: 4,
    t_critical_95: "2.776",
    ci_lower: "-1.83",
    ci_upper: "-1.21",
    classification: "INCONCLUSIVE",
  },
  warnings: [],
};

describe("renderGeometry isolation", () => {
  it("converts decimal strings strictly for chart coordinates and falls back safely", () => {
    expect(toPlotCoord("98.5")).toBe(98.5);
    expect(toPlotCoord("not-a-number")).toBe(0);
    const series = buildPlotSeries(
      [{ date: "2026-06-15", amount: "102.25" }],
      "date",
      ["amount"],
    );
    expect(series[0].amount).toBe("102.25");
    expect(series[0].__y_amount).toBe(102.25);
  });
});

describe("exporters string preservation", () => {
  let capturedBlobs: string[] = [];

  beforeEach(() => {
    capturedBlobs = [];
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => {
        void blob.text().then((txt) => capturedBlobs.push(txt));
        return "blob:mock";
      },
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("preserves full 50-digit strings in JSON and CSV exports without rounding", async () => {
    exportPriceJson(samplePrice);
    exportPriceCsv(samplePrice);

    const cf: CashFlowsResponse = {
      duration_ms: "0.50",
      git_sha: "3f6a19c",
      isin: "US9999000011",
      currency: "USD",
      settlement_date: "2026-06-15",
      event_count: 1,
      per_cashflow_pv_supported: false,
      remaining_cash_total: { amount: "3250.1234567890123456789", currency: "USD" },
      events: [
        {
          period_index: 1,
          accrual_start: "2025-12-15",
          accrual_end: "2026-06-15",
          coupon_date: "2026-06-15",
          payment_date: "2026-06-15",
          payment_adjusted: false,
          coupon_cash: "3250.1234567890123456789",
          principal_cash: "0",
          amount: { amount: "3250.1234567890123456789", currency: "USD" },
          event_kind: "coupon",
          status: "upcoming",
        },
      ],
    };
    exportCashFlowsJson(cf);
    exportCashFlowsCsv(cf);
    exportElasticityJson(sampleElasticity);

    await new Promise((r) => setTimeout(r, 10));
    expect(capturedBlobs).toHaveLength(5);
    expect(capturedBlobs[0]).toContain(HIGH_PRECISION_CLEAN);
    expect(capturedBlobs[1]).toContain(HIGH_PRECISION_CLEAN);
    expect(capturedBlobs[1]).toContain(HIGH_PRECISION_DIRTY);
    expect(capturedBlobs[2]).toContain("3250.1234567890123456789");
    expect(capturedBlobs[3]).toContain("3250.1234567890123456789");
    expect(capturedBlobs[4]).toContain("INCONCLUSIVE");
  });
});

describe("sessionStorage helpers", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("saves, loads, restores active bond, and clears session history", () => {
    const entry: SessionCalculationEntry = {
      id: "calc-1",
      timestamp: "2026-06-15T10:00:00Z",
      isin: "US9999000011",
      clean_price_per_100: HIGH_PRECISION_CLEAN,
      dirty_price_per_100: HIGH_PRECISION_DIRTY,
      yield_percent: "6.80",
      duration_ms: "1.23",
      status: "OK",
      request: {
        term_sheet: {
          isin: "US9999000011",
          bond_type: "FIXED_BULLET",
          currency: "USD",
          face_value: "100",
          coupon_rate: "6.50",
          coupon_rate_unit: "PERCENT",
          frequency: 2,
          day_count: "ACT_ACT_ISDA",
          issue_date: "2024-01-15",
          maturity_date: "2029-01-15",
          dated_date: "2024-01-15",
          end_of_month: false,
        },
        settlement: {
          mode: "EXPLICIT",
          settlement_date: "2026-06-15",
          trade_date: null,
          t_plus: null,
          business_day_convention: "FOLLOWING",
          calendar_mode: "WEEKEND",
          custom_calendar: null,
        },
        quote: {
          quote_type: "YIELD",
          value: "6.80",
          yield_unit: "PERCENT",
          compounding: "PERIODIC",
          compounding_freq: 2,
        },
        cash_mode: { enabled: false, trade_nominal: "100000", rounding_dp: null, rounding_mode: null },
      },
      response: samplePrice,
    };

    expect(loadSessionHistory()).toEqual([]);
    saveSessionHistory([entry]);
    saveActiveBond(entry);
    expect(loadSessionHistory()).toHaveLength(1);
    expect(loadActiveBond()?.clean_price_per_100).toBe(HIGH_PRECISION_CLEAN);

    clearSessionHistory();
    expect(loadSessionHistory()).toEqual([]);

    expect(loadBatchRunCount()).toBe(0);
    expect(incrementBatchRunCount()).toBe(1);
    expect(incrementBatchRunCount()).toBe(2);

    expect(loadSidebarCollapsed()).toBe(false);
    saveSidebarCollapsed(true);
    expect(loadSidebarCollapsed()).toBe(true);
  });
});

describe("BondIQ Assistant deterministic templates", () => {
  it("handles all 8 prompt chips with and without live context", () => {
    const topics: AssistantTopicId[] = [
      "clean_price",
      "dirty_price",
      "accrued_interest",
      "duration",
      "convexity",
      "yield_price",
      "elasticity_inconclusive",
      "input_rejected",
    ];

    for (const topic of topics) {
      const emptyExpl = explainTopic(topic, {});
      expect(emptyExpl.title.length).toBeGreaterThan(3);
      expect(emptyExpl.summary.length).toBeGreaterThan(10);

      const liveExpl = explainTopic(topic, {
        price: samplePrice,
        risk: sampleRisk,
        elasticity: sampleElasticity,
        lastError: new ApiClientError(422, {
          code: "TERM_SHEET_VALIDATION_ERROR",
          message: "Bad coupon",
          fields: [{ path: "term_sheet.coupon_rate", message: "must be >= 0" }],
        }),
      });
      expect(liveExpl.quotedValues.length).toBeGreaterThan(0);
    }

    const cleanLive = explainTopic("clean_price", { price: samplePrice });
    expect(cleanLive.quotedValues.join(" ")).toContain(HIGH_PRECISION_CLEAN);
  });

  it("explains every known backend error code and falls back cleanly on unknown codes", () => {
    const codes = getAllKnownErrorCodes();
    expect(codes.length).toBeGreaterThanOrEqual(10);
    for (const code of codes) {
      const res = explainBackendError(
        new ApiClientError(422, {
          code,
          message: "Backend validation failed",
          fields: [{ path: "field", message: "invalid" }],
        }),
      );
      expect(res.title).not.toContain(`Engine Rejection (${code})`);
      expect(res.remediation).toBeTruthy();
      expect(res.quotedValues).toContain(`Error code: ${code}`);
    }

    const unknown = explainBackendError(
      new ApiClientError(500, {
        code: "UNMAPPED_FUTURE_ERROR",
        message: "Unexpected failure",
        fields: [],
      }),
    );
    expect(unknown.title).toBe("Engine Rejection (UNMAPPED_FUTURE_ERROR)");
    expect(unknown.remediation).toBeTruthy();
  });
});
