import type { ApiClientError } from "./api";
import type { ElasticityResponse, PriceResponse, RiskResponse } from "./types";

export interface AssistantExplanation {
  title: string;
  summary: string;
  quotedValues: string[];
  remediation?: string;
}

export type AssistantTopicId =
  | "clean_price"
  | "dirty_price"
  | "accrued_interest"
  | "duration"
  | "convexity"
  | "yield_price"
  | "elasticity_inconclusive"
  | "input_rejected";

export interface AssistantContext {
  price?: PriceResponse | null;
  risk?: RiskResponse | null;
  elasticity?: ElasticityResponse | null;
  lastError?: ApiClientError | null;
}

const ERROR_EXPLANATIONS: Record<string, { title: string; fix: string }> = {
  FLOAT_INPUT_FORBIDDEN: {
    title: "Binary Floating-Point Input Rejected",
    fix: "Provide financial numbers as exact decimal strings (e.g. '7.25') rather than unquoted JSON floats.",
  },
  UNSUPPORTED_CONVENTION: {
    title: "Unsupported Tier 2 Convention or Feature",
    fix: "Use only Tier 1 instruments (fixed-rate bullet or zero-coupon) with regular coupon schedules and supported day-count/calendar conventions.",
  },
  CALENDAR_VALIDATION_ERROR: {
    title: "Calendar Provenance or Ordering Error",
    fix: "Select the built-in WEEKEND calendar or provide a custom holiday list with non-empty provenance and strictly ascending unique ISO dates.",
  },
  TERM_SHEET_VALIDATION_ERROR: {
    title: "Term-Sheet Invariant Violation",
    fix: "Verify issue_date <= dated_date < maturity_date, positive face value, non-negative coupon rate, and zero coupon rate when frequency is ZERO.",
  },
  CONVERGENCE_ERROR: {
    title: "Yield Solver Boundary or Convergence Failure",
    fix: "Ensure periodic yield exceeds -frequency and clean/dirty quote lies within solvable positive cash-flow bounds.",
  },
  PRICE_OUT_OF_BOUNDS: {
    title: "Dirty Price Out of Positive Bounds",
    fix: "Ensure target dirty price (clean price + accrued interest) is strictly greater than 0.",
  },
  ELASTICITY_VALIDATION_ERROR: {
    title: "Elasticity Dataset Constraint",
    fix: "Provide at least 2 observations for arc elasticity (3+ with non-constant prices for log-log OLS) and strictly positive prices and quantities.",
  },
  ELASTICITY_ROW_VALIDATION_ERROR: {
    title: "Elasticity CSV Row Parse Failure",
    fix: "Check the cited CSV row number for empty cells, non-numeric text, or non-positive price/quantity values.",
  },
  VALIDATION_ERROR: {
    title: "Schema or Syntactic Validation Failure",
    fix: "Review highlighted fields for required values, ISO YYYY-MM-DD dates, or valid decimal strings.",
  },
  UPLOAD_TOO_LARGE: {
    title: "Upload Exceeds 10 MiB Limit",
    fix: "Split the CSV or JSON payload into files smaller than 10 MiB.",
  },
  BATCH_JOB_NOT_FOUND: {
    title: "Batch Job Expired or Unknown",
    fix: "Batch results are held transiently in memory; re-submit the portfolio file to create a new job.",
  },
};

export function explainBackendError(err: ApiClientError): AssistantExplanation {
  const mapped = ERROR_EXPLANATIONS[err.code] ?? {
    title: `Engine Rejection (${err.code})`,
    fix: "Check the reported field path and message, then re-submit valid Tier 1 inputs.",
  };
  const fieldLines = (err.fields ?? []).map((f) => `${f.path}: ${f.message}`);
  return {
    title: mapped.title,
    summary: err.message,
    quotedValues: [`Error code: ${err.code}`, ...fieldLines],
    remediation: mapped.fix,
  };
}

export function explainTopic(topic: AssistantTopicId, ctx: AssistantContext): AssistantExplanation {
  const p = ctx.price;
  const r = ctx.risk;
  const el = ctx.elasticity;

  switch (topic) {
    case "clean_price":
      return {
        title: "What Clean Price Means",
        summary:
          "Clean price per 100 is the quoted market price excluding accrued coupon interest since the last coupon date. Market conventions quote clean prices so prices do not jump on coupon payment dates.",
        quotedValues: p
          ? [
              `Instrument: ${p.isin}`,
              `Clean Price (per 100): ${p.price_per_100.clean.exact}`,
              `Clean Cash (${p.cash_amount.clean.currency}): ${p.cash_amount.clean.exact}`,
            ]
          : ["No active pricing calculation yet."],
      };

    case "dirty_price":
      return {
        title: "What Dirty Price Means",
        summary:
          "Dirty (invoice) price equals Clean Price plus Accrued Interest and represents the present value of all future cash flows discounted at the yield.",
        quotedValues: p
          ? [
              `Dirty Price (per 100): ${p.price_per_100.dirty.exact}`,
              `Dirty Cash (${p.cash_amount.dirty.currency}): ${p.cash_amount.dirty.exact}`,
            ]
          : ["No active pricing calculation yet."],
      };

    case "accrued_interest":
      return {
        title: "Why Accrued Interest Exists",
        summary:
          "When settling between coupon dates, the seller earned interest from the previous coupon date up to settlement. The buyer compensates the seller via accrued interest computed under the bond's exact day-count convention.",
        quotedValues: p
          ? [
              `Settlement Date: ${p.settlement_date}`,
              `Accrued (per 100): ${p.price_per_100.accrued.exact}`,
              `Accrued Cash (${p.cash_amount.accrued.currency}): ${p.cash_amount.accrued.exact}`,
            ]
          : ["No active pricing calculation yet."],
      };

    case "duration":
      return {
        title: "What Duration Measures",
        summary:
          "Macaulay Duration is the present-value-weighted average time to cash flows (in years). Modified Duration measures percentage price sensitivity to a parallel change in yield, and DV01 gives the price drop per 1 bp yield increase.",
        quotedValues: r
          ? [
              `Macaulay Duration: ${r.macaulay_duration} yrs`,
              `Modified Duration: ${r.modified_duration}`,
              `DV01 (per 100): ${r.dv01_per_100}`,
            ]
          : ["Calculate risk metrics to view live duration values."],
      };

    case "convexity":
      return {
        title: "What Convexity Measures",
        summary:
          "Convexity captures the second-order curvature of the price-yield relationship. For option-free Tier 1 bullet and zero-coupon bonds, convexity is strictly positive, meaning prices rise faster when yields fall than they drop when yields rise.",
        quotedValues: r
          ? [`Convexity: ${r.convexity}`, `YTM (%): ${r.ytm_percent}%`]
          : ["Calculate risk metrics to view live convexity."],
      };

    case "yield_price":
      return {
        title: "How Yield Changes Affect Bond Prices",
        summary:
          "Because future cash flows are discounted by (1 + y/m)^(-p_k), bond prices move inversely and strictly convexly with yield. Higher coupon rates or shorter maturities dampen percentage price sensitivity.",
        quotedValues: p
          ? [
              `Yield (%): ${p.yield.percent}% (${p.yield.compounding})`,
              `Clean Price (per 100): ${p.price_per_100.clean.exact}`,
            ]
          : ["Price a bond in the Workbench to inspect live yield-price sensitivity."],
      };

    case "elasticity_inconclusive":
      return {
        title: "Why Elasticity May Be Inconclusive",
        summary:
          "BondIQ classifies log-log OLS elasticity strictly from its 95% Student-t confidence interval against |e| = 1. If the interval touches or crosses -1 or +1 (due to small sample size or noise), neither ELASTIC nor INELASTIC can be established.",
        quotedValues: el?.ols
          ? [
              `Elasticity: ${el.ols.elasticity}`,
              `95% CI: [${el.ols.ci_lower}, ${el.ols.ci_upper}]`,
              `Classification: ${el.ols.classification}`,
            ]
          : ["Run a 3+ observation log-log OLS analysis in Elasticity Lab to inspect CI bounds."],
      };

    case "input_rejected":
      if (ctx.lastError) {
        return explainBackendError(ctx.lastError);
      }
      return {
        title: "Why an Input Was Rejected",
        summary:
          "The Python backend validates every term sheet, schedule, calendar, and numerical bound deterministically. Excluded Tier 2 features (stubs, amortization, callable, floating, discount curves) and binary floats are rejected explicitly.",
        quotedValues: ["No recent rejection recorded in this session."],
      };
  }
}

export function getAllKnownErrorCodes(): string[] {
  return Object.keys(ERROR_EXPLANATIONS);
}
