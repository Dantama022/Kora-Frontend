import { readFileSync } from "fs";
import path from "path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axe from "axe-core";

import { PositionDetailDrawer } from "@/components/invoice/PositionDetailDrawer";
import { ActivePosition } from "@/components/invoice/PositionDetailDrawer.stories";
import messages from "@/messages/en.json";
import type { Invoice, InvoicePosition } from "@/types";

const position = ActivePosition.args!.position as InvoicePosition;
const invoice = ActivePosition.args!.invoice as Invoice;

type Props = Partial<React.ComponentProps<typeof PositionDetailDrawer>>;

function ui(props: Props = {}) {
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
      <PositionDetailDrawer
        open
        onOpenChange={() => {}}
        position={position}
        invoice={invoice}
        {...props}
      />
    </NextIntlClientProvider>
  );
}

const report = () => document.querySelector<HTMLElement>("body > [data-print-standalone]");
const exportButton = () => screen.getByRole("button", { name: "Export as PDF" });

describe("PositionDetailDrawer export", () => {
  const print = vi.fn();
  const open = vi.fn();

  beforeEach(() => {
    print.mockReset();
    vi.stubGlobal("print", print);
    vi.stubGlobal("open", open);
    document.title = "Investor Dashboard";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prints the same report fields through PrintLayout, without a popup", () => {
    let printed: { title: string; rows: string[][]; headings: string[]; styled: boolean } | null = null;
    print.mockImplementation(() => {
      const el = report()!;
      printed = {
        title: document.title,
        headings: within(el).getAllByRole("heading").map((h) => h.textContent ?? ""),
        rows: Array.from(el.querySelectorAll(".print-layout tr")).map((tr) =>
          Array.from(tr.children).map((cell) => cell.textContent ?? ""),
        ),
        styled: !!document.getElementById("kora-print-styles-v2"),
      };
    });
    render(ui());
    expect(report()).toBeNull();

    fireEvent.click(exportButton());

    expect(print).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(printed).toEqual({
      title: "Position Details - INV-2024-001",
      headings: ["Position Details Report", "Invoice Information", "Position Details"],
      rows: [
        ["Field", "Value"],
        ["Invoice Number", "INV-2024-001"],
        ["Debtor", "Global Buyers Inc"],
        ["Invoice Amount", expect.stringContaining("50,000")],
        ["Field", "Value"],
        ["Invested Amount", expect.stringContaining("5,000")],
        ["Expected Return", expect.stringContaining("300")],
        ["ROI", "6.00%"],
        ["Status", "active"],
      ],
      styled: true,
    });
  });

  it("renders markup in an invoice number as text", () => {
    const payload = `</title><script>alert(1)</script><img src=x onerror="alert(2)">`;
    render(
      ui({ invoice: { ...invoice, metadata: { ...invoice.metadata, invoiceNumber: payload } } }),
    );
    fireEvent.click(exportButton());

    expect(within(report()!).getByText(payload)).toBeInTheDocument();
    expect(report()!.querySelector("script, img")).toBeNull();
  });

  it("removes the report and restores the title after printing, and can print again", () => {
    render(ui());
    for (const calls of [1, 2]) {
      fireEvent.click(exportButton());
      expect(print).toHaveBeenCalledTimes(calls);
      expect(report()).not.toBeNull();
      act(() => void window.dispatchEvent(new Event("afterprint")));
      expect(report()).toBeNull();
      expect(document.title).toBe("Investor Dashboard");
    }
  });

  it("prints once per click when the browser never fires afterprint", () => {
    render(ui());
    fireEvent.click(exportButton());
    fireEvent.click(exportButton());
    expect(print).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll("[data-print-standalone]")).toHaveLength(1);
  });

  it("drops the report when the drawer closes", () => {
    const { rerender } = render(ui());
    fireEvent.click(exportButton());
    rerender(ui({ open: false }));
    expect(report()).toBeNull();
    rerender(ui({ open: true }));
    expect(report()).toBeNull();
  });

  it("shows a toast and stays usable when printing is unavailable", () => {
    print.mockImplementation(() => {
      throw new Error("blocked");
    });
    render(ui());
    fireEvent.click(exportButton());

    expect(toast.error).toHaveBeenCalledWith(
      messages.investorDashboard.positionReport.printFailed,
    );
    expect(report()).toBeNull();
    expect(exportButton()).toBeEnabled();
  });

  it.each([
    ["invoice", { invoice: null }],
    ["position", { position: null }],
  ])("keeps the button disabled while the %s is missing", (_name, props) => {
    render(ui({ ...props, loading: true }));
    expect(exportButton()).toBeDisabled();
    fireEvent.click(exportButton());
    expect(print).not.toHaveBeenCalled();
  });

  it("no longer builds HTML by hand", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../PositionDetailDrawer.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/document\.write|escapeHtml|window\.open/);
  });
});

// ─── Semantic description-list markup ─────────────────────────────────────────

describe("PositionDetailDrawer semantic metrics", () => {
  it("renders Investment Summary metrics as a <dl>", () => {
    render(ui());
    // All dt/dd pairs must be descendants of a dl element
    const dls = document.querySelectorAll("dl");
    expect(dls.length).toBeGreaterThan(0);

    const dtTexts = Array.from(document.querySelectorAll("dt")).map(
      (dt) => dt.textContent?.trim() ?? "",
    );
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.investedAmount);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.expectedReturn);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.roi);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.status);
  });

  it("renders Key Dates as a <dl>", () => {
    render(ui());
    const dtTexts = Array.from(document.querySelectorAll("dt")).map(
      (dt) => dt.textContent?.trim() ?? "",
    );
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.investmentDate);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.maturityDate);
  });

  it("renders Related Invoice inline pairs as <dt>/<dd>", () => {
    render(ui());
    const dtTexts = Array.from(document.querySelectorAll("dt")).map(
      (dt) => dt.textContent?.trim() ?? "",
    );
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.debtor);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.amount);
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.apr);
  });

  it("renders Yield Earned as <dt>/<dd> when yieldEarned > 0", () => {
    const repaidPosition = {
      ...position,
      status: "repaid" as const,
      yieldEarned: 312.5,
    };
    render(ui({ position: repaidPosition }));
    const dtTexts = Array.from(document.querySelectorAll("dt")).map(
      (dt) => dt.textContent?.trim() ?? "",
    );
    expect(dtTexts).toContain(messages.investorDashboard.positionReport.yieldEarned);
  });

  it("contains no bare <p> inside metric cards for label/value pairs", () => {
    render(ui());
    // The metric grid cards should use dt/dd, not p for label+value
    const dls = document.querySelectorAll("dl");
    dls.forEach((dl) => {
      // Inside each dl, there should be no raw <p> elements acting as labels
      const paragraphsWithUppercase = Array.from(dl.querySelectorAll("p")).filter(
        (p) => p.className.includes("uppercase"),
      );
      expect(paragraphsWithUppercase).toHaveLength(0);
    });
  });
});

// ─── Export button accessible name ────────────────────────────────────────────

describe("PositionDetailDrawer export button accessibility", () => {
  it("export button has a non-empty accessible name via its text content", () => {
    render(ui());
    const btn = screen.getByRole("button", {
      name: messages.investorDashboard.positionReport.exportPdf,
    });
    expect(btn).toBeInTheDocument();
    expect(btn).not.toHaveAttribute("aria-label", "");
  });

  it("export button is disabled and has an accessible name in the loading state", () => {
    render(ui({ position: null, invoice: null, loading: true }));
    const btn = screen.getByRole("button", {
      name: messages.investorDashboard.positionReport.exportPdf,
    });
    expect(btn).toBeDisabled();
    // Even when disabled the accessible name must be present (non-empty text)
    expect(btn.textContent?.trim()).toBeTruthy();
  });
});

// ─── Loading skeleton accessibility ───────────────────────────────────────────

describe("PositionDetailDrawer loading skeleton", () => {
  it("announces loading state with role=status and aria-busy=true", () => {
    render(ui({ position: null, invoice: null, loading: true }));
    const region = document.querySelector("[role='status']");
    expect(region).not.toBeNull();
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(region).toHaveAttribute(
      "aria-label",
      messages.investorDashboard.positionReport.loadingLabel,
    );
  });

  it("does not render a loading region when position and invoice are present", () => {
    render(ui());
    expect(document.querySelector("[role='status']")).toBeNull();
  });
});

// ─── Missing invoice state accessibility ──────────────────────────────────────

describe("PositionDetailDrawer missing data states", () => {
  it("drawer is closed when both position and invoice are null and loading=false", () => {
    render(ui({ position: null, invoice: null, loading: false }));
    // Drawer should not be open (open && loading = false)
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders skeletons when loading=true with no data", () => {
    render(ui({ position: null, invoice: null, loading: true }));
    // The drawer is open in loading state; skeletons render inside role=status
    const region = document.querySelector("[role='status']");
    expect(region).not.toBeNull();
  });
});

// ─── Axe accessibility audit ──────────────────────────────────────────────────

describe("PositionDetailDrawer axe audit", () => {
  async function expectNoSeriousAxeViolations(container: HTMLElement) {
    const results = await axe.run(container, {
      rules: {
        // jsdom has no layout engine so contrast cannot be computed.
        "color-contrast": { enabled: false },
        // The drawer is rendered in isolation without page landmarks.
        region: { enabled: false },
      },
    });
    const serious = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(
      serious.map(
        (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target).join(", ")})`,
      ),
    ).toEqual([]);
  }

  it("has no serious or critical axe violations in the active position view", async () => {
    const { container } = render(ui());
    await expectNoSeriousAxeViolations(container);
  });

  it("has no serious or critical axe violations in the loading state", async () => {
    const { container } = render(
      ui({ position: null, invoice: null, loading: true }),
    );
    await expectNoSeriousAxeViolations(container);
  });

  it("has no serious or critical axe violations when yield is earned (repaid)", async () => {
    const repaidPosition = {
      ...position,
      status: "repaid" as const,
      yieldEarned: 312.5,
    };
    const { container } = render(ui({ position: repaidPosition }));
    await expectNoSeriousAxeViolations(container);
  });
});
