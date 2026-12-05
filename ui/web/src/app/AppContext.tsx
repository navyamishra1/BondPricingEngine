import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient, ApiClientError } from "../lib/api";
import type { AssistantTopicId } from "../lib/assistantTemplates";
import {
  clearSessionHistory,
  incrementBatchRunCount,
  loadActiveBond,
  loadBatchRunCount,
  loadSessionHistory,
  saveActiveBond,
  saveSessionHistory,
  type SessionCalculationEntry,
} from "../lib/session";
import type { ElasticityResponse, MetaResponse, PriceRequestPayload } from "../lib/types";

interface AppContextValue {
  meta: MetaResponse | undefined;
  metaStatus: "ONLINE" | "CONNECTING" | "UNREACHABLE";
  refetchMeta: () => void;
  history: SessionCalculationEntry[];
  activeBond: SessionCalculationEntry | null;
  draftRequest: PriceRequestPayload | null;
  setDraftRequest: (req: PriceRequestPayload | null) => void;
  recordCalculation: (entry: SessionCalculationEntry) => void;
  selectHistoryEntry: (entry: SessionCalculationEntry) => void;
  clearHistory: () => void;
  batchRunsCount: number;
  bumpBatchRuns: () => void;
  lastElasticity: ElasticityResponse | null;
  setLastElasticity: (el: ElasticityResponse | null) => void;
  lastError: ApiClientError | null;
  setLastError: (err: ApiClientError | null) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  assistantTopic: AssistantTopicId;
  openAssistantWithTopic: (topic: AssistantTopicId) => void;
  workbenchMode: "YIELD" | "CLEAN_PRICE" | "DIRTY_PRICE";
  setWorkbenchMode: (m: "YIELD" | "CLEAN_PRICE" | "DIRTY_PRICE") => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const metaQuery = useQuery({
    queryKey: ["engine-meta"],
    queryFn: ({ signal }) => apiClient.getMeta(signal),
    retry: 1,
    staleTime: 30_000,
  });

  const metaStatus: "ONLINE" | "CONNECTING" | "UNREACHABLE" = metaQuery.isLoading
    ? "CONNECTING"
    : metaQuery.isError
      ? "UNREACHABLE"
      : "ONLINE";

  const [history, setHistory] = useState<SessionCalculationEntry[]>(() => loadSessionHistory());
  const [activeBond, setActiveBond] = useState<SessionCalculationEntry | null>(() => loadActiveBond());
  const [draftRequest, setDraftRequest] = useState<PriceRequestPayload | null>(null);
  const [batchRunsCount, setBatchRunsCount] = useState<number>(() => loadBatchRunCount());
  const [lastElasticity, setLastElasticity] = useState<ElasticityResponse | null>(null);
  const [lastError, setLastError] = useState<ApiClientError | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantTopic, setAssistantTopic] = useState<AssistantTopicId>("clean_price");
  const [workbenchMode, setWorkbenchMode] = useState<"YIELD" | "CLEAN_PRICE" | "DIRTY_PRICE">("YIELD");

  useEffect(() => {
    saveSessionHistory(history);
  }, [history]);

  const recordCalculation = useCallback((entry: SessionCalculationEntry) => {
    setHistory((prev) => [entry, ...prev].slice(0, 50));
    if (entry.status === "OK") {
      setActiveBond(entry);
      saveActiveBond(entry);
    }
  }, []);

  const selectHistoryEntry = useCallback((entry: SessionCalculationEntry) => {
    setDraftRequest(entry.request);
    if (entry.status === "OK") {
      setActiveBond(entry);
      saveActiveBond(entry);
    }
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setActiveBond(null);
    clearSessionHistory();
    saveActiveBond(null);
  }, []);

  const bumpBatchRuns = useCallback(() => {
    setBatchRunsCount(incrementBatchRunCount());
  }, []);

  const openAssistantWithTopic = useCallback((topic: AssistantTopicId) => {
    setAssistantTopic(topic);
    setAssistantOpen(true);
  }, []);

  return (
    <AppContext.Provider
      value={{
        meta: metaQuery.data,
        metaStatus,
        refetchMeta: () => {
          void metaQuery.refetch();
        },
        history,
        activeBond,
        draftRequest,
        setDraftRequest,
        recordCalculation,
        selectHistoryEntry,
        clearHistory,
        batchRunsCount,
        bumpBatchRuns,
        lastElasticity,
        setLastElasticity,
        lastError,
        setLastError,
        assistantOpen,
        setAssistantOpen,
        assistantTopic,
        openAssistantWithTopic,
        workbenchMode,
        setWorkbenchMode,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppContext must be used inside AppProvider");
  return ctx;
}
