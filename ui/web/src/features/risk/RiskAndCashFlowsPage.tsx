import * as Tabs from "@radix-ui/react-tabs";
import { useSearchParams } from "react-router-dom";
import { useAppContext } from "../../app/AppContext";
import { CashFlowsPage } from "../cashflows/CashFlowsPage";
import { RiskAnalyticsPage } from "./RiskAnalyticsPage";

export function RiskAndCashFlowsPage() {
  const { activeBond } = useAppContext();
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") === "cashflows" ? "cashflows" : "risk";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold text-ink-primary">Risk & Cash Flows</h1>
          <p className="text-[13px] text-ink-muted">
            Analytical sensitivities, backend-repriced scenario curve, and deterministic cash-flow schedule
            {activeBond?.isin ? (
              <>
                {" "}
                for <span className="font-mono-num text-ink-primary">{activeBond.isin}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <Tabs.Root
        value={activeTab}
        onValueChange={(v) => setParams(v === "cashflows" ? { tab: "cashflows" } : {})}
        className="space-y-5"
      >
        <Tabs.List className="inline-flex rounded-control border border-white/10 bg-bg-primary/70 p-1">
          <Tabs.Trigger
            value="risk"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted transition data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Yield & Risk Scenarios
          </Tabs.Trigger>
          <Tabs.Trigger
            value="cashflows"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted transition data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Cash-Flow Schedule
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="risk">
          <RiskAnalyticsPage embedded />
        </Tabs.Content>

        <Tabs.Content value="cashflows">
          <CashFlowsPage embedded />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
