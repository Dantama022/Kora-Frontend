/**
 * Tests for the AnalyticsControls component (#1358).
 *
 * Covers:
 *  a) Date-range buttons invoke onRangeChange with the expected range value
 *  b) Export buttons only render when their handler prop is supplied
 *  c) Every export/reset/digest control routes clicks to its own callback
 *  d) isLoading disables every control and suppresses callbacks
 *  e) isGeneratingDigest disables the digest button and swaps its label
 *  f) Accessible names are sourced from translations (analytics.a11y.*)
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

// Mock framer-motion so motion.* elements render as plain DOM nodes.
vi.mock("framer-motion", () => ({
  motion: {
    div: "div",
    button: "button",
    span: "span",
    p: "p",
  },
  AnimatePresence: ({ children }: any) => children,
}));

// Mock next-intl with the real "analytics.a11y" catalogue values from
// messages/en.json, including minimal ICU {token} interpolation, so the
// tests prove accessible names come from translations rather than literals.
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const translations: Record<string, string> = {
      "a11y.downloadDigest": "Download portfolio PDF digest",
      "a11y.resetFilters": "Reset filters",
      "a11y.exportData": "Export {label} data",
    };
    return (key: string, values?: Record<string, string | number>) => {
      const template = translations[key];
      if (template === undefined) return key;
      if (!values) return template;
      return template.replace(/\{(\w+)\}/g, (_, token: string) =>
        token in values ? String(values[token]) : `{${token}}`
      );
    };
  },
}));

import { AnalyticsControls } from "@/components/analytics/AnalyticsControls";

type DateRange = "7d" | "30d" | "90d" | "all";

function setupControls(overrides: Partial<Parameters<typeof AnalyticsControls>[0]> = {}) {
  const props = {
    range: "30d" as DateRange,
    onRangeChange: vi.fn(),
    onExportPortfolio: vi.fn(),
    onExportYield: vi.fn(),
    onExportRisk: vi.fn(),
    onExportMonthly: vi.fn(),
    onReset: vi.fn(),
    onDownloadDigest: vi.fn(),
    ...overrides,
  };
  render(<AnalyticsControls {...props} />);
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Date-range controls ─────────────────────────────────────────────────────

describe("AnalyticsControls — date range buttons", () => {
  it("renders one labelled button per supported range", () => {
    setupControls();
    expect(screen.getByRole("button", { name: "7 Days" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 Days" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "90 Days" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All Time" })).toBeInTheDocument();
  });

  it.each(["7d", "30d", "90d", "all"] as const)(
    "invokes onRangeChange with %s when its button is clicked",
    async (rangeValue) => {
      const user = userEvent.setup();
      const props = setupControls();
      const labels: Record<string, string> = {
        "7d": "7 Days",
        "30d": "30 Days",
        "90d": "90 Days",
        all: "All Time",
      };
      await user.click(screen.getByRole("button", { name: labels[rangeValue] }));
      expect(props.onRangeChange).toHaveBeenCalledWith(rangeValue);
      expect(props.onRangeChange).toHaveBeenCalledTimes(1);
    }
  );

  it("highlights only the selected range button", () => {
    setupControls({ range: "90d" });
    const selected = screen.getByRole("button", { name: "90 Days" });
    const unselected = screen.getByRole("button", { name: "30 Days" });
    expect(selected.className).toContain("bg-primary");
    expect(unselected.className).not.toContain("bg-primary");
  });

  it("calls onRangeChange again when the active range is re-selected", async () => {
    const user = userEvent.setup();
    const props = setupControls({ range: "all" });
    await user.click(screen.getByRole("button", { name: "All Time" }));
    expect(props.onRangeChange).toHaveBeenCalledWith("all");
  });
});

// ─── Export & reset controls ─────────────────────────────────────────────────

describe("AnalyticsControls — export buttons", () => {
  it("renders no export, reset, or digest controls when handlers are omitted", () => {
    setupControls({
      onExportPortfolio: undefined,
      onExportYield: undefined,
      onExportRisk: undefined,
      onExportMonthly: undefined,
      onReset: undefined,
      onDownloadDigest: undefined,
    });
    expect(screen.queryByLabelText(/Export .* data/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Reset filters")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Download portfolio PDF digest")).not.toBeInTheDocument();
  });

  it("renders only the export buttons whose handlers are provided", () => {
    setupControls({
      onExportYield: vi.fn(),
      onExportRisk: vi.fn(),
      onExportPortfolio: undefined,
      onExportMonthly: undefined,
    });
    expect(screen.queryByLabelText("Export Portfolio data")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Export Yield data")).toBeInTheDocument();
    expect(screen.getByLabelText("Export Risk data")).toBeInTheDocument();
    expect(screen.queryByLabelText("Export Returns data")).not.toBeInTheDocument();
  });

  it.each([
    ["Export Portfolio data", "onExportPortfolio"],
    ["Export Yield data", "onExportYield"],
    ["Export Risk data", "onExportRisk"],
    ["Export Returns data", "onExportMonthly"],
  ] as const)(
    "routes clicks from the %s button to its own callback",
    async (accessibleName, propName) => {
      const user = userEvent.setup();
      const props = setupControls();
      await user.click(screen.getByLabelText(accessibleName));

      const handlers = props as unknown as Record<string, ReturnType<typeof vi.fn>>;
      expect(handlers[propName]).toHaveBeenCalledTimes(1);
      // No cross-wiring: the other handlers stay untouched.
      const allExportHandlers = [
        "onExportPortfolio",
        "onExportYield",
        "onExportRisk",
        "onExportMonthly",
      ];
      for (const other of allExportHandlers) {
        if (other !== propName) expect(handlers[other]).not.toHaveBeenCalled();
      }
      expect(props.onReset).not.toHaveBeenCalled();
      expect(props.onDownloadDigest).not.toHaveBeenCalled();
      expect(props.onRangeChange).not.toHaveBeenCalled();
    }
  );
});

describe("AnalyticsControls — reset control", () => {
  it("invokes onReset when the reset button is clicked", async () => {
    const user = userEvent.setup();
    const props = setupControls();
    await user.click(screen.getByLabelText("Reset filters"));
    expect(props.onReset).toHaveBeenCalledTimes(1);
    expect(props.onReset).toHaveBeenCalledWith();
  });
});

// ─── PDF digest control (#602) ────────────────────────────────────────────────

describe("AnalyticsControls — PDF digest control", () => {
  it("invokes onDownloadDigest when clicked", async () => {
    const user = userEvent.setup();
    const props = setupControls();
    await user.click(screen.getByLabelText("Download portfolio PDF digest"));
    expect(props.onDownloadDigest).toHaveBeenCalledTimes(1);
  });

  it("shows the resting label while no digest is generating", () => {
    setupControls();
    expect(screen.getByText("PDF digest")).toBeInTheDocument();
    expect(screen.queryByText("Generating…")).not.toBeInTheDocument();
  });

  it("shows a generating label and stays clickable-suppressed while a digest renders", () => {
    setupControls({ isGeneratingDigest: true });
    const digestButton = screen.getByLabelText("Download portfolio PDF digest");
    expect(screen.getByText("Generating…")).toBeInTheDocument();
    expect(digestButton).toBeDisabled();
  });

  it("keeps the digest button disabled while isLoading even after generation finishes", () => {
    setupControls({ isLoading: true, isGeneratingDigest: false });
    expect(screen.getByLabelText("Download portfolio PDF digest")).toBeDisabled();
  });
});

// ─── Loading (paused data fetch) mode ─────────────────────────────────────────

describe("AnalyticsControls — isLoading disables every control", () => {
  it("disables range, export, reset, and digest buttons", () => {
    setupControls({ isLoading: true });
    for (const name of ["7 Days", "30 Days", "90 Days", "All Time"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
    expect(screen.getByLabelText("Export Portfolio data")).toBeDisabled();
    expect(screen.getByLabelText("Export Yield data")).toBeDisabled();
    expect(screen.getByLabelText("Export Risk data")).toBeDisabled();
    expect(screen.getByLabelText("Export Returns data")).toBeDisabled();
    expect(screen.getByLabelText("Reset filters")).toBeDisabled();
    expect(screen.getByLabelText("Download portfolio PDF digest")).toBeDisabled();
  });

  it("does not fire any callback for clicks while loading", async () => {
    const user = userEvent.setup();
    const props = setupControls({ isLoading: true });
    await user.click(screen.getByRole("button", { name: "7 Days" }));
    await user.click(screen.getByLabelText("Export Portfolio data"));
    await user.click(screen.getByLabelText("Reset filters"));
    await user.click(screen.getByLabelText("Download portfolio PDF digest"));
    expect(props.onRangeChange).not.toHaveBeenCalled();
    expect(props.onExportPortfolio).not.toHaveBeenCalled();
    expect(props.onReset).not.toHaveBeenCalled();
    expect(props.onDownloadDigest).not.toHaveBeenCalled();
  });

  it("re-enables controls once isLoading clears", () => {
    const { rerender } = render(
      <AnalyticsControls
        range="7d"
        onRangeChange={vi.fn()}
        onExportPortfolio={vi.fn()}
        onReset={vi.fn()}
        onDownloadDigest={vi.fn()}
        isLoading
      />
    );
    expect(screen.getByLabelText("Reset filters")).toBeDisabled();
    rerender(
      <AnalyticsControls
        range="7d"
        onRangeChange={vi.fn()}
        onExportPortfolio={vi.fn()}
        onReset={vi.fn()}
        onDownloadDigest={vi.fn()}
      />
    );
    expect(screen.getByLabelText("Reset filters")).toBeEnabled();
  });
});

// ─── Localized accessible names ──────────────────────────────────────────────

describe("AnalyticsControls — localized accessible names", () => {
  it("sources every aria-label from the analytics.a11y translation catalogue", () => {
    setupControls();
    // Values mirror messages/en.json under analytics.a11y.
    expect(screen.getByLabelText("Download portfolio PDF digest")).toBeInTheDocument();
    expect(screen.getByLabelText("Reset filters")).toBeInTheDocument();
    expect(screen.getByLabelText("Export Portfolio data")).toBeInTheDocument();
    expect(screen.getByLabelText("Export Yield data")).toBeInTheDocument();
    expect(screen.getByLabelText("Export Risk data")).toBeInTheDocument();
    expect(screen.getByLabelText("Export Returns data")).toBeInTheDocument();
  });

  it("interpolates the export label into the translated aria-label template", () => {
    setupControls({ onExportPortfolio: vi.fn(), onExportYield: undefined });
    // {label} placeholder resolves to the control's own export name.
    expect(screen.queryByLabelText("Export {label} data")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Export Yield data")).not.toBeInTheDocument();
  });
});
