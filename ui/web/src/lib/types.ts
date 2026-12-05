export interface ApiErrorField {
  path: string;
  message: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  fields: ApiErrorField[];
}

export interface MetaResponse {
  duration_ms: string;
  engine_version: string;
  git_sha: string;
  python_version: string;
  decimal_precision_digits: number;
  tier1_only: boolean;
  supported_instrument_types: string[];
  supported_day_counts: string[];
  supported_business_day_conventions: string[];
  supported_frequencies: Array<{ value: number; name: string }>;
  supported_compounding: string[];
  rate_units: Array<{ value: "PERCENT" | "FRACTION" | "BPS"; label: string }>;
  calendar_modes: Array<{ value: "WEEKEND" | "CUSTOM"; label: string }>;
  quote_types: Array<{ value: "CLEAN_PRICE" | "DIRTY_PRICE" | "YIELD"; label: string }>;
  rounding_options: {
    decimal_places: number[];
    modes: Array<{ value: "HALF_EVEN" | "HALF_UP"; label: string }>;
  };
  supported_conventions_count: number;
  unsupported_tier2_features: string[];
  last_verification: VerificationResult | null;
}

export interface VerificationResult {
  passed: boolean;
  exit_code: number;
  summary: string;
  timestamp: string;
  git_sha: string;
}

export interface TermSheetPayload {
  isin: string;
  bond_type: string;
  currency: string;
  face_value: string;
  coupon_rate: string;
  coupon_rate_unit: "FRACTION" | "PERCENT" | "BPS";
  frequency: number;
  day_count: string;
  issue_date: string;
  maturity_date: string;
  dated_date?: string | null;
  end_of_month: boolean;
}

export interface CustomCalendarPayload {
  name: string;
  provenance: string;
  holidays: string[];
}

export interface SettlementPayload {
  mode: "EXPLICIT" | "T_PLUS";
  settlement_date?: string | null;
  trade_date?: string | null;
  t_plus?: number | null;
  business_day_convention: string;
  calendar_mode: "WEEKEND" | "CUSTOM";
  custom_calendar?: CustomCalendarPayload | null;
}

export interface QuotePayload {
  quote_type: "CLEAN_PRICE" | "DIRTY_PRICE" | "YIELD";
  value: string;
  yield_unit: "FRACTION" | "PERCENT" | "BPS";
  compounding: "PERIODIC" | "CONTINUOUS" | "SIMPLE";
  compounding_freq?: number | null;
}

export interface CashModePayload {
  enabled: boolean;
  trade_nominal?: string | null;
  rounding_dp?: number | null;
  rounding_mode?: "HALF_EVEN" | "HALF_UP" | null;
}

export interface PriceRequestPayload {
  term_sheet: TermSheetPayload;
  settlement: SettlementPayload;
  quote: QuotePayload;
  cash_mode: CashModePayload;
}

export interface PriceValuePair {
  exact: string;
  rounded: string;
}

export interface CashValuePair {
  exact: string;
  rounded: string;
  currency: string;
}

export interface PriceResponse {
  duration_ms: string;
  git_sha: string;
  isin: string;
  settlement_date: string;
  currency: string;
  price_per_100: {
    clean: PriceValuePair;
    dirty: PriceValuePair;
    accrued: PriceValuePair;
  };
  cash_amount: {
    clean: CashValuePair;
    dirty: CashValuePair;
    accrued: CashValuePair;
  };
  settlement_consideration: {
    exact: string;
    rounded: string;
    currency: string;
    rounding_dp: number;
    rounding_mode: string;
  } | null;
  yield: {
    fraction: string;
    percent: string;
    display_percent?: string;
    compounding: string;
    unit: string;
  };
  details: {
    previous_coupon_date: string | null;
    next_coupon_date: string | null;
    payment_date_adjusted: boolean;
    rounding_policy: string;
    applied_conventions: Record<string, unknown>;
  };
}

export interface RiskResponse {
  duration_ms: string;
  git_sha: string;
  isin: string;
  settlement_date: string;
  ytm_fraction: string;
  ytm_percent: string;
  macaulay_duration: string;
  modified_duration: string;
  convexity: string;
  dv01_per_100: string;
  dv01_cash: { amount: string; currency: string };
  display?: {
    ytm_percent: string;
    macaulay_duration: string;
    modified_duration: string;
    convexity: string;
    dv01_per_100: string;
    dv01_cash_amount: string;
  };
  risk_contribution_supported: boolean;
}

export interface ScenarioPoint {
  yield_fraction: string;
  yield_percent: string;
  display_yield_percent?: string;
  clean_price_per_100: string;
  display_clean_price_per_100?: string;
  dirty_price_per_100: string;
  display_dirty_price_per_100?: string;
  delta_clean_per_100: string;
  display_delta_clean_per_100?: string;
  delta_dirty_per_100: string;
}

export interface ScenarioResponse {
  duration_ms: string;
  git_sha: string;
  isin: string;
  base_yield_fraction: string;
  base_yield_percent: string;
  base_clean_price_per_100: string;
  base_dirty_price_per_100: string;
  points: ScenarioPoint[];
}

export interface CashFlowEvent {
  period_index: number;
  accrual_start: string;
  accrual_end: string;
  coupon_date: string;
  payment_date: string;
  payment_adjusted: boolean;
  coupon_cash: string;
  principal_cash: string;
  amount: { amount: string; currency: string };
  event_kind: "coupon" | "redemption" | "coupon_and_redemption";
  status: "paid" | "upcoming" | "final";
}

export interface CashFlowsResponse {
  duration_ms: string;
  git_sha: string;
  isin: string;
  settlement_date: string;
  currency: string;
  event_count: number;
  per_cashflow_pv_supported: boolean;
  remaining_cash_total: { amount: string; currency: string };
  events: CashFlowEvent[];
}

export interface ElasticityResponse {
  duration_ms: string;
  git_sha: string;
  sample_size: number;
  fitted_line_supported: boolean;
  positive_elasticity_anomalous: boolean;
  observations: Array<{ price: string; quantity: string }>;
  arc_estimates: Array<{
    price_1: string;
    quantity_1: string;
    price_2: string;
    quantity_2: string;
    arc_elasticity: string;
    display_arc_elasticity?: string;
  }>;
  ols: {
    elasticity: string;
    intercept: string;
    standard_error: string;
    r_squared: string;
    sample_size: number;
    degrees_of_freedom: number;
    t_critical_95: string;
    ci_lower: string;
    ci_upper: string;
    display?: {
      elasticity: string;
      standard_error: string;
      r_squared: string;
      ci_lower: string;
      ci_upper: string;
    };
    classification: "ELASTIC" | "INELASTIC" | "INCONCLUSIVE";
  } | null;
  warnings: string[];
}

export interface BatchValidateResponse {
  duration_ms: string;
  git_sha: string;
  total_count: number;
  valid_count: number;
  invalid_count: number;
  preview_rows: Array<{
    row_index: number;
    isin: string;
    status: "VALID" | "INVALID";
    settlement_date?: string;
    quote_type?: string;
    quote_value?: string;
    error?: string;
  }>;
  invalid_rows: Array<{
    row_index: number;
    isin: string;
    status: string;
    code: string;
    message: string;
    fields: ApiErrorField[];
  }>;
}

export interface BatchJobResponse {
  duration_ms: string;
  git_sha: string;
  job_id: string;
  status: string;
  progress_supported: boolean;
  progress: number | null;
  cancellation_supported: boolean;
  counts: { total: number; succeeded: number; failed: number };
  elapsed_ms?: string;
}

export interface BatchResultRow {
  row_index: number;
  isin: string;
  status: "OK" | "ERROR";
  clean_price_per_100: string | null;
  dirty_price_per_100: string | null;
  accrued_per_100: string | null;
  yield_percent: string | null;
  error_code: string | null;
  error_message: string | null;
  fields: ApiErrorField[];
}

export interface BatchResultsPage {
  duration_ms: string;
  git_sha: string;
  job_id: string;
  offset: number;
  limit: number;
  total_filtered: number;
  counts: { total: number; succeeded: number; failed: number };
  rows: BatchResultRow[];
}
