import type { PriceRequestPayload, PriceResponse, RiskResponse } from "./types";

const HISTORY_KEY = "bondiq_session_history_v1";
const BATCH_COUNT_KEY = "bondiq_session_batch_runs_v1";
const ACTIVE_BOND_KEY = "bondiq_active_bond_v1";
const SIDEBAR_KEY = "bondiq_sidebar_collapsed_v1";

export interface SessionCalculationEntry {
  id: string;
  timestamp: string;
  isin: string;
  clean_price_per_100: string;
  dirty_price_per_100: string;
  yield_percent: string;
  duration_ms: string;
  status: "OK" | "ERROR";
  request: PriceRequestPayload;
  response?: PriceResponse;
  risk?: RiskResponse;
}

export function loadSessionHistory(): SessionCalculationEntry[] {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as SessionCalculationEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveSessionHistory(entries: SessionCalculationEntry[]): void {
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSessionHistory(): void {
  try {
    sessionStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
}

export function loadBatchRunCount(): number {
  try {
    const raw = sessionStorage.getItem(BATCH_COUNT_KEY);
    return raw ? parseInt(raw, 10) || 0 : 0;
  } catch {
    return 0;
  }
}

export function incrementBatchRunCount(): number {
  const next = loadBatchRunCount() + 1;
  try {
    sessionStorage.setItem(BATCH_COUNT_KEY, String(next));
  } catch {
    // Ignore
  }
  return next;
}

export function saveActiveBond(entry: SessionCalculationEntry | null): void {
  try {
    if (entry === null) sessionStorage.removeItem(ACTIVE_BOND_KEY);
    else sessionStorage.setItem(ACTIVE_BOND_KEY, JSON.stringify(entry));
  } catch {
    // Ignore
  }
}

export function loadActiveBond(): SessionCalculationEntry | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_BOND_KEY);
    return raw ? (JSON.parse(raw) as SessionCalculationEntry) : null;
  } catch {
    return null;
  }
}

export function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "true" : "false");
  } catch {
    // Ignore
  }
}
