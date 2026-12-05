import type {
  ApiErrorPayload,
  BatchJobResponse,
  BatchResultsPage,
  BatchValidateResponse,
  CashFlowsResponse,
  ElasticityResponse,
  MetaResponse,
  PriceRequestPayload,
  PriceResponse,
  RiskResponse,
  ScenarioResponse,
  VerificationResult,
} from "./types";

export class ApiClientError extends Error {
  readonly code: string;
  readonly fields: ApiErrorPayload["fields"];
  readonly status: number;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.status = status;
    this.code = payload.code;
    this.fields = payload.fields;
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(path, init);
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const errPayload: ApiErrorPayload =
      parsed && typeof parsed === "object" && "code" in parsed && "message" in parsed
        ? (parsed as ApiErrorPayload)
        : {
            code: `HTTP_${res.status}`,
            message: res.statusText || "Request failed",
            fields: [],
          };
    throw new ApiClientError(res.status, errPayload);
  }
  return parsed as T;
}

export const apiClient = {
  getMeta(signal?: AbortSignal): Promise<MetaResponse> {
    return requestJson<MetaResponse>("/api/v1/meta", { signal });
  },

  runVerify(): Promise<{ duration_ms: string; git_sha: string; verification: VerificationResult }> {
    return requestJson("/api/v1/verify", { method: "POST" });
  },

  getSessionAverage(durationsMs: string[]): Promise<{ average_ms: string | null; count: number }> {
    return requestJson("/api/v1/metrics/average", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ durations_ms: durationsMs }),
    });
  },

  priceBond(payload: PriceRequestPayload, signal?: AbortSignal): Promise<PriceResponse> {
    return requestJson<PriceResponse>("/api/v1/price", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  },

  getRisk(
    payload: Omit<PriceRequestPayload, "cash_mode">,
    signal?: AbortSignal,
  ): Promise<RiskResponse> {
    return requestJson<RiskResponse>("/api/v1/risk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  },

  getScenario(
    payload: {
      term_sheet: PriceRequestPayload["term_sheet"];
      settlement: PriceRequestPayload["settlement"];
      base_yield: string;
      yield_unit: "FRACTION" | "PERCENT" | "BPS";
      compounding: "PERIODIC" | "CONTINUOUS" | "SIMPLE";
      compounding_freq?: number | null;
      yields?: string[];
      start_yield?: string;
      end_yield?: string;
      num_points?: number;
    },
    signal?: AbortSignal,
  ): Promise<ScenarioResponse> {
    return requestJson<ScenarioResponse>("/api/v1/scenario/price-yield", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  },

  getCashFlows(
    payload: {
      term_sheet: PriceRequestPayload["term_sheet"];
      settlement: PriceRequestPayload["settlement"];
    },
    signal?: AbortSignal,
  ): Promise<CashFlowsResponse> {
    return requestJson<CashFlowsResponse>("/api/v1/cashflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  },

  analyzeElasticityJson(
    observations: Array<{ price: string; quantity: string }>,
    signal?: AbortSignal,
  ): Promise<ElasticityResponse> {
    return requestJson<ElasticityResponse>("/api/v1/elasticity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ observations }),
      signal,
    });
  },

  analyzeElasticityCsv(
    file: File,
    priceColumn: string,
    quantityColumn: string,
    signal?: AbortSignal,
  ): Promise<ElasticityResponse> {
    const form = new FormData();
    form.append("file", file);
    form.append("price_column", priceColumn);
    form.append("quantity_column", quantityColumn);
    return requestJson<ElasticityResponse>("/api/v1/elasticity", {
      method: "POST",
      body: form,
      signal,
    });
  },

  validateBatchFile(file: File): Promise<BatchValidateResponse> {
    const form = new FormData();
    form.append("file", file);
    return requestJson<BatchValidateResponse>("/api/v1/batch/validate", {
      method: "POST",
      body: form,
    });
  },

  runBatchFile(file: File, workers: 1 | 2 | 4): Promise<BatchJobResponse> {
    const form = new FormData();
    form.append("file", file);
    form.append("workers", String(workers));
    return requestJson<BatchJobResponse>("/api/v1/batch", {
      method: "POST",
      body: form,
    });
  },

  getBatchStatus(jobId: string): Promise<BatchJobResponse> {
    return requestJson<BatchJobResponse>(`/api/v1/batch/${encodeURIComponent(jobId)}`);
  },

  getBatchResults(
    jobId: string,
    params: {
      offset: number;
      limit: number;
      statusFilter: string;
      sortBy: string;
      sortDir: string;
      search: string;
    },
  ): Promise<BatchResultsPage> {
    const qs = new URLSearchParams({
      offset: String(params.offset),
      limit: String(params.limit),
      status_filter: params.statusFilter,
      sort_by: params.sortBy,
      sort_dir: params.sortDir,
      search: params.search,
    });
    return requestJson<BatchResultsPage>(
      `/api/v1/batch/${encodeURIComponent(jobId)}/results?${qs.toString()}`,
    );
  },
};
