import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppProvider } from "./app/AppContext";
import { AppShell } from "./app/AppShell";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage";
import { AssistantDrawer } from "./features/assistant/AssistantDrawer";
import { OverviewPage } from "./features/overview/OverviewPage";
import { PricingWorkbenchPage } from "./features/pricing/PricingWorkbenchPage";
import { RiskAndCashFlowsPage } from "./features/risk/RiskAndCashFlowsPage";

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <BrowserRouter>
          <AppShell assistantDrawer={<AssistantDrawer />}>
            <Routes>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/workbench" element={<PricingWorkbenchPage />} />
              <Route path="/risk" element={<RiskAndCashFlowsPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              {/* Compatibility redirects */}
              <Route path="/cashflows" element={<Navigate to="/risk?tab=cashflows" replace />} />
              <Route path="/elasticity" element={<Navigate to="/analytics" replace />} />
              <Route path="/portfolio" element={<Navigate to="/analytics?tab=portfolio" replace />} />
            </Routes>
          </AppShell>
          <Toaster
            theme="dark"
            position="bottom-right"
            duration={4000}
            toastOptions={{
              classNames: {
                toast: "!bg-[#131F34] !border-white/20 !text-[#E8EEF8]",
                title: "!text-[#E8EEF8]",
                description: "!text-[#8FA0BA]",
              },
              style: {
                background: "#131F34",
                border: "1px solid rgba(255,255,255,0.18)",
                color: "#E8EEF8",
              },
            }}
          />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
