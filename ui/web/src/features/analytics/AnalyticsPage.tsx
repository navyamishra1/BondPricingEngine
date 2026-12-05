import * as Tabs from "@radix-ui/react-tabs";
import { useSearchParams } from "react-router-dom";
import { ElasticityLabPage } from "../elasticity/ElasticityLabPage";
import { PortfolioPage } from "../portfolio/PortfolioPage";

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") === "portfolio" ? "portfolio" : "elasticity";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold text-ink-primary">Analytics</h1>
        <p className="text-[13px] text-ink-muted">
          Demand elasticity estimation (50-digit Decimal log-log OLS) and multi-worker portfolio batch pricing
        </p>
      </div>

      <Tabs.Root
        value={activeTab}
        onValueChange={(v) => setParams(v === "portfolio" ? { tab: "portfolio" } : {})}
        className="space-y-5"
      >
        <Tabs.List className="inline-flex rounded-control border border-white/10 bg-bg-primary/70 p-1">
          <Tabs.Trigger
            value="elasticity"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted transition data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Elasticity Lab
          </Tabs.Trigger>
          <Tabs.Trigger
            value="portfolio"
            className="min-h-[38px] rounded-[8px] px-4 text-[13px] font-medium text-ink-muted transition data-[state=active]:bg-accent/15 data-[state=active]:text-ink-primary"
          >
            Batch Portfolio
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="elasticity">
          <ElasticityLabPage embedded />
        </Tabs.Content>

        <Tabs.Content value="portfolio">
          <PortfolioPage embedded />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
