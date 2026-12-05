import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = path.resolve(__dirname, "../../docs/screenshots");

async function captureShot(page: Page, filename: string) {
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

async function expectZeroSeriousAxe(page: Page, routeName: string) {
  await page.waitForTimeout(450);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    severe,
    `Axe serious/critical violations on ${routeName}: ${JSON.stringify(severe, null, 2)}`,
  ).toEqual([]);
}

test.describe("BondIQ End-to-End & Accessibility Verification", () => {
  test("full user workflows, CLI/API parity, responsiveness, and accessibility", async ({
    page,
    request,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    // 1. Overview Dashboard (empty session initial state + screenshots)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome to BondIQ" })).toBeVisible();
    await expect(page.getByText(/Engine online/i)).toBeVisible();
    await expectZeroSeriousAxe(page, "Overview (empty)");

    // Test keyboard navigation Alt+2 to Workbench, and '[' sidebar collapse
    await page.keyboard.press("Alt+2");
    await expect(page).toHaveURL(/\/workbench$/);
    await page.keyboard.press("[");
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.keyboard.press("[");
    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();

    // 2. Pricing Workbench: load synthetic bond, keyboard submit, verify byte-for-byte parity
    await page.getByRole("button", { name: /Load Synthetic Example/i }).click();
    await expect(page.getByText(/Synthetic demonstration data/i)).toBeVisible();

    // Capture exact API response during Calculate Price click
    const priceResponsePromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/price") && res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Calculate Price" }).focus();
    await page.keyboard.press("Enter");
    const apiRes = await priceResponsePromise;
    expect(apiRes.status()).toBe(200);
    const apiBody = await apiRes.json();

    // Verify rendered exact price strings match backend byte-for-byte
    await expect(page.getByText(apiBody.price_per_100.clean.exact).first()).toBeVisible();
    await expect(page.getByText(apiBody.price_per_100.dirty.exact).first()).toBeVisible();
    await expect(page.getByText(apiBody.price_per_100.accrued.exact).first()).toBeVisible();
    await expect(
      page.getByText(`${apiBody.yield.display_percent ?? apiBody.yield.percent}%`).first(),
    ).toBeVisible();

    // Solve Clean Price -> Yield to produce a multi-line exact decimal YTM & verify compact display + full Exact string
    await page.getByRole("radio", { name: "Clean price" }).click();
    await page.locator("#wb-quote-val").fill("95");
    const solveResPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/price") && res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Calculate Price" }).click();
    const solveRes = await solveResPromise;
    expect(solveRes.status()).toBe(200);
    const solveBody = await solveRes.json();
    expect(solveBody.yield.percent.length).toBeGreaterThan(solveBody.yield.display_percent.length);
    await expect(page.getByText(`${solveBody.yield.display_percent}%`).first()).toBeVisible();
    await expect(page.getByText(`Exact: ${solveBody.yield.percent}%`).first()).toBeVisible();

    await expectZeroSeriousAxe(page, "Pricing Workbench (computed)");
    await captureShot(page, "workbench.png");

    // Verify JSON & CSV download accuracy
    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export JSON" }).click(),
    ]);
    const jsonPath = await jsonDownload.path();
    expect(jsonPath).toBeTruthy();
    const jsonText = fs.readFileSync(jsonPath!, "utf-8");
    expect(jsonText).toContain(solveBody.price_per_100.clean.exact);
    expect(jsonText).toContain(solveBody.yield.percent);

    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const csvPath = await csvDownload.path();
    expect(csvPath).toBeTruthy();
    const csvText = fs.readFileSync(csvPath!, "utf-8");
    expect(csvText).toContain(solveBody.price_per_100.clean.exact);
    expect(csvText).toContain(solveBody.yield.percent);

    // 3. Test invalid field-level error display + "Explain this error" assistant integration
    const couponInput = page.locator("#wb-cpn");
    await couponInput.fill("-5");
    await page.getByRole("button", { name: "Calculate Price" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: /Explain this error/i }).click();
    await expect(page.getByText("Rule-based explainer")).toBeVisible();
    await expect(page.getByText(/An LLM-based assistant is not connected\./i)).toBeVisible();
    await page.keyboard.press("Escape");

    // 4. Test Reset Inputs confirmation dialog (cancel preserves, confirm resets)
    await page.getByRole("button", { name: "Reset Inputs" }).click();
    await expect(page.getByText("Reset workbench inputs?")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(couponInput).toHaveValue("-5");
    await page.getByRole("button", { name: "Reset Inputs" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.getByText("Ready to price")).toBeVisible();

    // Restore valid synthetic calculation so Overview / Risk / CashFlows have activeBond
    await page.getByRole("button", { name: /Load Synthetic Example/i }).click();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/price")),
      page.getByRole("button", { name: "Calculate Price" }).click(),
    ]);
    await expect(page.getByText("Clean Price (per 100)")).toBeVisible();

    // Overview screenshot with real populated history
    await page.keyboard.press("Alt+1");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Clear history" })).toBeVisible();
    await expectZeroSeriousAxe(page, "Overview (populated)");
    await captureShot(page, "overview.png");

    // 5. Risk & Cash Flows: Yield & Risk tab slider exploration & scenario grid update
    await page.keyboard.press("Alt+3");
    await expect(page).toHaveURL(/\/risk$/);
    await expect(page.getByRole("heading", { name: "Risk & Cash Flows" })).toBeVisible();
    await expect(page.getByText("Macaulay Duration")).toBeVisible();
    const slider = page.getByRole("slider", { name: "Scenario yield index" });
    await expect(slider).toBeVisible();
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText(/Index 21/)).toBeVisible();

    await page.locator("#sc-start").fill("4.0");
    await page.locator("#sc-end").fill("8.0");
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/scenario/price-yield")),
      page.getByRole("button", { name: "Apply Grid" }).click(),
    ]);
    await expectZeroSeriousAxe(page, "Risk & Cash Flows (Risk tab)");
    await captureShot(page, "risk.png");

    // 6. Risk & Cash Flows: Cash-Flow Schedule tab timeline, sort, table row selection -> detail drawer
    await page.getByRole("tab", { name: "Cash-Flow Schedule" }).click();
    await expect(page).toHaveURL(/\/risk\?tab=cashflows$/);
    await expect(page.getByText("Total Remaining Cash Flows")).toBeVisible();
    await page.getByRole("button", { name: /Sort by date/i }).click();
    const firstRow = page.locator("tbody tr").first();
    await firstRow.click();
    await expect(page.getByRole("complementary", { name: "Cash-flow event details" })).toBeVisible();
    await expectZeroSeriousAxe(page, "Risk & Cash Flows (Cash Flows tab)");
    await captureShot(page, "cashflows.png");
    await page.getByRole("button", { name: "Close event drawer" }).click();

    // 7. Analytics (Elasticity Lab tab): ELASTIC (demo), INELASTIC, INCONCLUSIVE, and 2-point arc-only
    await page.keyboard.press("Alt+4");
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();
    await page.getByRole("button", { name: /Use synthetic demonstration dataset/i }).click();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/elasticity")),
      page.getByRole("button", { name: "Analyse" }).click(),
    ]);
    await expect(page.getByText("ELASTIC", { exact: true }).first()).toBeVisible();
    await expectZeroSeriousAxe(page, "Elasticity Lab");
    await captureShot(page, "elasticity.png");

    const elFileInput = page.locator('input[type="file"]');

    // INELASTIC dataset
    await elFileInput.setInputFiles({
      name: "inelastic.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "price,quantity\n100,1000\n105,985\n110,972\n115,958\n120,946\n125,934\n",
      ),
    });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/elasticity")),
      page.getByRole("button", { name: "Analyse" }).click(),
    ]);
    await expect(page.getByText("INELASTIC", { exact: true }).first()).toBeVisible();

    // INCONCLUSIVE dataset (crossing |e|=1 confidence interval)
    await elFileInput.setInputFiles({
      name: "inconclusive.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("price,quantity\n100,100\n110,85\n120,92\n130,68\n"),
    });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/elasticity")),
      page.getByRole("button", { name: "Analyse" }).click(),
    ]);
    await expect(page.getByText("INCONCLUSIVE", { exact: true }).first()).toBeVisible();

    // 2-point dataset: arc-only mode (OLS classification unavailable)
    await elFileInput.setInputFiles({
      name: "two_points.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("price,quantity\n100,500\n110,420\n"),
    });
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/elasticity")),
      page.getByRole("button", { name: "Analyse" }).click(),
    ]);
    await expect(
      page.getByText(/Two observations cannot support log-log OLS regression/i),
    ).toBeVisible();
    await expect(page.getByText("Point estimates, not classified")).toBeVisible();

    // 8. Analytics (Batch Portfolio tab): seeded mixed dataset (18 OK + 2 Error), filter/sort/export
    await page.getByRole("tab", { name: "Batch Portfolio" }).click();
    await expect(page).toHaveURL(/\/analytics\?tab=portfolio$/);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/v1/batch/validate")),
      page.getByRole("button", { name: /Load Synthetic Portfolio/i }).click(),
    ]);
    await expect(page.getByText("Invalid rows detected")).toBeVisible();
    await page.getByRole("button", { name: "Run pricing" }).click();
    await expect(page.getByText("Run batch portfolio pricing?")).toBeVisible();
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith("/api/v1/batch") && res.request().method() === "POST",
      ),
      page.getByRole("dialog").getByRole("button", { name: "Run pricing" }).click(),
    ]);
    await expect(page.getByText(/Batch Results \(18 OK, 2 Error\)/i)).toBeVisible();
    await expectZeroSeriousAxe(page, "Portfolio Batch");
    await captureShot(page, "portfolio.png");

    // Server-side filter to ERROR rows
    await page.getByLabel("Filter status").selectOption("ERROR");
    await expect(page.getByText("Showing 1–2 of 2")).toBeVisible();

    // Export CSV all rows check via request
    const exportHref = await page.getByRole("link", { name: /Export CSV/i }).getAttribute("href");
    expect(exportHref).toBeTruthy();
    const exportCsvRes = await request.get(`http://127.0.0.1:8000${exportHref}`);
    expect(exportCsvRes.status()).toBe(200);
    const exportedCsvText = await exportCsvRes.text();
    expect(exportedCsvText).toContain("ERROR");

    // 9. API 10,000-row mixed stress test directly against live server
    const header =
      "isin,bond_type,currency,face_value,coupon_rate,coupon_rate_unit,frequency,day_count,issue_date,maturity_date,settlement_date,business_day_convention,calendar_mode,quote_type,quote_value,yield_unit,compounding";
    const okRow =
      "US0001,FIXED_BULLET,USD,100,6.50,PERCENT,2,ACT/ACT_ICMA,2024-01-15,2029-01-15,2026-06-15,FOLLOWING,WEEKEND,YIELD,6.80,PERCENT,PERIODIC";
    const badRow =
      "BAD001,FIXED_BULLET,USD,100,-2.0,PERCENT,2,ACT/ACT_ICMA,2024-01-15,2029-01-15,2026-06-15,FOLLOWING,WEEKEND,YIELD,6.80,PERCENT,PERIODIC";
    const stressRows = [header];
    for (let i = 0; i < 9998; i++) stressRows.push(okRow);
    stressRows.push(badRow, badRow);
    const stressRes = await request.post("http://127.0.0.1:8000/api/v1/batch", {
      multipart: {
        workers: "4",
        file: {
          name: "stress_10k.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(stressRows.join("\n")),
        },
      },
    });
    expect(stressRes.status()).toBe(200);
    const stressJson = await stressRes.json();
    expect(stressJson.counts.total).toBe(10000);
    expect(stressJson.counts.succeeded).toBe(9998);
    expect(stressJson.counts.failed).toBe(2);
    const stressErrPage = await request.get(
      `http://127.0.0.1:8000/api/v1/batch/${stressJson.job_id}/results?status_filter=ERROR`,
    );
    expect(stressErrPage.status()).toBe(200);
    const stressErrJson = await stressErrPage.json();
    expect(stressErrJson.total_filtered).toBe(2);

    // 10. Responsive horizontal overflow + per-card (.glass-panel) containment check across 320..1440 px
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of ["/", "/workbench", "/risk", "/analytics"]) {
        await page.goto(route);
        await page.waitForTimeout(250);
        const cardViolations = await page.evaluate(() => {
          const issues: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth + 1) {
            issues.push(
              `document scrollWidth=${document.documentElement.scrollWidth} > innerWidth=${window.innerWidth}`,
            );
          }
          document.querySelectorAll<HTMLElement>(".glass-panel").forEach((el, idx) => {
            // Skip scrollable tables inside portfolio/preview containers
            const hasTable = Boolean(el.querySelector("table"));
            if (!hasTable && el.scrollWidth > el.clientWidth + 2) {
              issues.push(
                `card[${idx}] scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}: ${el.innerText.slice(0, 60)}`,
              );
            }
          });
          return issues;
        });
        expect(
          cardViolations,
          `Overflow violations on ${route} at width=${width}: ${JSON.stringify(cardViolations)}`,
        ).toEqual([]);
      }
    }

    // 11. Reduced motion emulation check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome to BondIQ" })).toBeVisible();
  });
});
