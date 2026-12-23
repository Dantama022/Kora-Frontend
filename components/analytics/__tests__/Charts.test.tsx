/// <reference types="@testing-library/jest-dom" />
/**
 * Accessibility tests for the marketplace and portfolio chart widgets (#1394).
 *
 * Every chart must expose a text alternative built from
 * `analytics.chartA11y` messages: a `role="img"` element with an aria-label
 * (or a visually hidden summary for interactive widgets). Covers data updates
 * and the empty-data fallback (`chartA11y.empty`).
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import Charts, { MarketplaceAprHistogram, MarketplaceRiskDistribution } from "../Charts";

// Resolve lazy recharts wrappers synchronously; chart internals are covered by
// recharts itself, so these tests focus on the accessible summaries.
vi.mock("next/dynamic", () => ({
  default: () => {
    return function DynamicChartWrapper({ children }: { children?: React.ReactNode }) {
      return <div data-testid="dynamic-chart">{children}</div>;
    };
  },
}));

vi.mock("@/hooks/useBreakpoint", () => ({
  useBreakpoint: () => ({
    breakpoint: "lg",
    isMobile: false,
    isTablet: false,
    isDesktop: true,
    width: 1280,
  }),
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en as any}>
      {ui}
    </NextIntlClientProvider>
  );
}

const portfolio = [
  { month: "Jan", value: 1200 },
  { month: "Feb", value: 3400 },
];
const yieldData = [
  { month: "Jan", yield: 150 },
  { month: "Feb", yield: 275 },
];
const risk = [
  { name: "AAA", value: 60, color: "#10b981" },
  { name: "BBB", value: 40, color: "#f59e0b" },
];
const monthly = [
  { month: "Jan", return: 1.5 },
  { month: "Feb", return: 2.25 },
];

describe("Charts accessibility summaries (#1394)", () => {
  it("labels all four charts with data-driven summaries", () => {
    renderWithIntl(
      <Charts portfolio={portfolio} yieldData={yieldData} risk={risk} monthly={monthly} />
    );

    const figures = screen.getAllByRole("img");
    expect(figures).toHaveLength(4);

    expect(
      screen.getByRole("img", {
        name: "Portfolio Growth (USDC). 2 data points: Jan: $1,200; Feb: $3,400.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Monthly Yield Earned (USDC). 2 data points: Jan: $150; Feb: $275.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Risk Distribution. 2 segments: AAA: 60%; BBB: 40%.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Monthly Return Rate (%). 2 data points: Jan: 1.5%; Feb: 2.25%.",
      })
    ).toBeInTheDocument();
  });

  it("updates the accessible summaries when chart data changes", () => {
    const { rerender } = renderWithIntl(
      <Charts portfolio={portfolio} yieldData={yieldData} risk={risk} monthly={monthly} />
    );

    rerender(
      <NextIntlClientProvider locale="en" messages={en as any}>
        <Charts
          portfolio={[{ month: "Mar", value: 5000 }]}
          yieldData={[{ month: "Mar", yield: 320 }]}
          risk={[{ name: "CCC", value: 100, color: "#ef4444" }]}
          monthly={[{ month: "Mar", return: 3.1 }]}
        />
      </NextIntlClientProvider>
    );

    expect(
      screen.getByRole("img", {
        name: "Portfolio Growth (USDC). 1 data point: Mar: $5,000.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Monthly Yield Earned (USDC). 1 data point: Mar: $320.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Risk Distribution. 1 segment: CCC: 100%.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Monthly Return Rate (%). 1 data point: Mar: 3.1%.",
      })
    ).toBeInTheDocument();

    expect(screen.queryByRole("img", { name: /Portfolio Growth.*Jan/ })).not.toBeInTheDocument();
  });

  it("uses chartA11y.empty for empty charts and shows visible empty states", () => {
    renderWithIntl(<Charts portfolio={[]} yieldData={[]} risk={[]} monthly={[]} />);

    expect(
      screen.getByRole("img", {
        name: `${en.analytics.charts.portfolioGrowth}. No data available.`,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: `${en.analytics.charts.monthlyYield}. No data available.`,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: `${en.analytics.charts.riskDistribution}. No data available.`,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: `${en.analytics.charts.monthlyReturn}. No data available.`,
      })
    ).toBeInTheDocument();

    expect(screen.getByText(en.analytics.charts.empty.portfolio)).toBeInTheDocument();
    expect(screen.getByText(en.analytics.charts.empty.yield)).toBeInTheDocument();
    expect(screen.getByText(en.analytics.charts.noPositions)).toBeInTheDocument();
    expect(screen.getByText(en.analytics.charts.empty.monthly)).toBeInTheDocument();
  });
});

describe("MarketplaceAprHistogram accessibility summary (#1394)", () => {
  it("summarises bucket counts and includes zero buckets", () => {
    renderWithIntl(
      <MarketplaceAprHistogram
        invoices={[
          { terms: { apr: 5 } },
          { terms: { apr: 12 } },
          { terms: { apr: 18 } },
          { terms: { apr: 45 } },
          { terms: { apr: 50 } },
        ]}
      />
    );

    expect(
      screen.getByRole("img", {
        name: "APR Distribution Histogram. 5 data points: 0-10%: 1; 10-20%: 2; 20-30%: 0; 30-40%: 0; 40-50%: 2.",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("5 invoices")).toBeInTheDocument();
  });

  it("updates the summary after re-entry with new invoice data", () => {
    const { rerender } = renderWithIntl(
      <MarketplaceAprHistogram invoices={[{ terms: { apr: 5 } }]} />
    );

    expect(
      screen.getByRole("img", {
        name: "APR Distribution Histogram. 5 data points: 0-10%: 1; 10-20%: 0; 20-30%: 0; 30-40%: 0; 40-50%: 0.",
      })
    ).toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="en" messages={en as any}>
        <MarketplaceAprHistogram
          invoices={[
            { terms: { apr: 10 } },
            { terms: { apr: 20 } },
            { terms: { apr: 30 } },
            { terms: { apr: 40 } },
          ]}
        />
      </NextIntlClientProvider>
    );

    expect(
      screen.getByRole("img", {
        name: "APR Distribution Histogram. 5 data points: 0-10%: 0; 10-20%: 1; 20-30%: 1; 30-40%: 1; 40-50%: 1.",
      })
    ).toBeInTheDocument();
  });

  it("uses chartA11y.empty when there are no invoices", () => {
    renderWithIntl(<MarketplaceAprHistogram invoices={[]} />);

    expect(
      screen.getByRole("img", {
        name: "APR Distribution Histogram. No data available.",
      })
    ).toBeInTheDocument();
    expect(screen.getByText(en.analytics.charts.noAprDistribution)).toBeInTheDocument();
  });
});

describe("MarketplaceRiskDistribution accessibility summary (#1394)", () => {
  const onRiskSegmentClick = vi.fn();

  beforeEach(() => {
    onRiskSegmentClick.mockReset();
  });

  it("renders a screen-reader summary of risk tier percentages", () => {
    renderWithIntl(
      <MarketplaceRiskDistribution
        invoices={[
          { riskTier: "AAA" },
          { riskTier: "AAA" },
          { riskTier: "BBB" },
          { riskTier: "CCC" },
        ]}
        onRiskSegmentClick={onRiskSegmentClick}
      />
    );

    expect(
      screen.getByRole("img", {
        name: "Risk Tier Distribution. 3 segments: AAA: 50%; BBB: 25%; CCC: 25%.",
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("marketplace-risk-distribution-summary")).toHaveTextContent(
      "Risk Tier Distribution. 3 segments: AAA: 50%; BBB: 25%; CCC: 25%."
    );
  });

  it("keeps filter buttons interactive while exposing the summary", () => {
    renderWithIntl(
      <MarketplaceRiskDistribution
        invoices={[{ riskTier: "AAA" }, { riskTier: "BBB" }]}
        selectedRiskTiers={["AAA"]}
        onRiskSegmentClick={onRiskSegmentClick}
      />
    );

    const aaaButton = screen.getByRole("button", { name: /AAA/ });
    fireEvent.click(aaaButton);
    expect(onRiskSegmentClick).toHaveBeenCalledWith("AAA");
  });

  it("updates the summary when the filtered invoices change", () => {
    const { rerender } = renderWithIntl(
      <MarketplaceRiskDistribution invoices={[{ riskTier: "AAA" }]} />
    );

    expect(
      screen.getByRole("img", {
        name: "Risk Tier Distribution. 1 segment: AAA: 100%.",
      })
    ).toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="en" messages={en as any}>
        <MarketplaceRiskDistribution invoices={[{ riskTier: "AAA" }, { riskTier: "BB" }]} />
      </NextIntlClientProvider>
    );

    expect(
      screen.getByRole("img", {
        name: "Risk Tier Distribution. 2 segments: AAA: 50%; BB: 50%.",
      })
    ).toBeInTheDocument();
  });

  it("uses chartA11y.empty when there are no invoices", () => {
    renderWithIntl(<MarketplaceRiskDistribution invoices={[]} />);

    expect(
      screen.getByRole("img", {
        name: "Risk Tier Distribution. No data available.",
      })
    ).toBeInTheDocument();
    expect(screen.getByText(en.analytics.charts.noRiskTierData)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
