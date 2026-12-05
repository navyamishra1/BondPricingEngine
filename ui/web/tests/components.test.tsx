import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AppProvider, useAppContext } from "../src/app/AppContext";
import { PricePer100Display } from "../src/components/Primitives";
import { AssistantDrawer } from "../src/features/assistant/AssistantDrawer";
import { CashFlowsPage } from "../src/features/cashflows/CashFlowsPage";
import { PricingWorkbenchPage } from "../src/features/pricing/PricingWorkbenchPage";
import { RiskAnalyticsPage } from "../src/features/risk/RiskAnalyticsPage";
import type { MetaResponse } from "../src/lib/types";
import { useReducedMotion } from "../src/lib/useReducedMotion";

const CUSTOM_META: MetaResponse = {
  duration_ms: "0.40",
  engine_version: "1.0.0",
  git_sha: "3f6a19c",
  python_version: "3.12.10",
  decimal_precision_digits: 50,
  tier1_only: true,
  supported_instrument_types: ["FIXED_BULLET", "ZERO_COUPON"],
  supported_day_counts: ["ACT_ACT_ISDA", "THIRTY_360_US"],
  supported_business_day_conventions: ["FOLLOWING", "MODIFIED_FOLLOWING"],
  supported_frequencies: [
    { value: 0, name: "ZERO" },
    { value: 2, name: "SEMI_ANNUAL" },
  ],
  supported_compounding: ["PERIODIC", "CONTINUOUS"],
  rate_units: [
    { value: "PERCENT", label: "Percent (%)" },
    { value: "FRACTION", label: "Decimal fraction" },
  ],
  calendar_modes: [
    { value: "WEEKEND", label: "Weekend Calendar" },
    { value: "CUSTOM", label: "Custom Holiday List" },
  ],
  quote_types: [
    { value: "YIELD", label: "Yield -> Price" },
    { value: "CLEAN_PRICE", label: "Clean Price -> Yield" },
    { value: "DIRTY_PRICE", label: "Dirty Price -> Yield" },
  ],
  rounding_options: {
    decimal_places: [2, 4],
    modes: [{ value: "HALF_EVEN", label: "Banker's Rounding (HALF_EVEN)" }],
  },
  supported_conventions_count: 2,
  unsupported_tier2_features: ["Floating-rate bonds"],
  last_verification: null,
};

function renderWithApp(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AppProvider>{ui}</AppProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("useReducedMotion", () => {
  const origMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = origMatchMedia;
  });

  function MotionProbe() {
    const reduced = useReducedMotion();
    return <span data-testid="motion-state">{reduced ? "REDUCED" : "FULL"}</span>;
  }

  it("reflects prefers-reduced-motion media query", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    render(<MotionProbe />);
    expect(screen.getByTestId("motion-state")).toHaveTextContent("REDUCED");
  });
});

describe("API-driven dropdowns and empty states", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(CUSTOM_META),
        json: async () => CUSTOM_META,
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("populates Workbench selects exclusively from /api/v1/meta", async () => {
    renderWithApp(<PricingWorkbenchPage />);

    await waitFor(() => {
      const dcSelect = screen.getByLabelText("Day-count convention") as HTMLSelectElement;
      const optionValues = Array.from(dcSelect.options).map((o) => o.value);
      expect(optionValues).toEqual(["ACT_ACT_ISDA", "THIRTY_360_US"]);
    });

    const instSelect = screen.getByLabelText("Instrument type") as HTMLSelectElement;
    expect(Array.from(instSelect.options).map((o) => o.value)).toEqual(["FIXED_BULLET", "ZERO_COUPON"]);
  });

  it("renders empty states on Risk and CashFlows when no active calculation exists", () => {
    renderWithApp(<RiskAnalyticsPage />);
    expect(screen.getByText(/No bond selected for risk analysis/i)).toBeInTheDocument();

    renderWithApp(<CashFlowsPage />);
    expect(screen.getByText(/No bond selected for cash-flow schedule/i)).toBeInTheDocument();
  });

  it("opens AssistantDrawer, shows rule-based badges, and updates topic text cleanly", async () => {
    function AssistantHarness() {
      const { setAssistantOpen } = useAppContext();
      return (
        <>
          <button type="button" onClick={() => setAssistantOpen(true)}>
            Trigger Assistant
          </button>
          <AssistantDrawer />
        </>
      );
    }

    renderWithApp(<AssistantHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Trigger Assistant" }));

    expect(await screen.findByText("Rule-based explainer")).toBeInTheDocument();
    expect(screen.getByText(/An LLM-based assistant is not connected\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /What convexity measures/i }));
    expect(await screen.findByText("What Convexity Measures")).toBeInTheDocument();
  });

  it("displays compact primary values while copying full-precision exact values", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <PricePer100Display
        label="Clean Price (per 100)"
        value="98.123457"
        exact="98.123456789012345678901234567890123456789012345678"
      />,
    );
    expect(screen.getByText("98.123457")).toBeInTheDocument();
    expect(
      screen.getByText(/Exact: 98\.123456789012345678901234567890123456789012345678/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy Clean Price (per 100)" }));
    expect(writeText).toHaveBeenCalledWith("98.123456789012345678901234567890123456789012345678");
  });
});
