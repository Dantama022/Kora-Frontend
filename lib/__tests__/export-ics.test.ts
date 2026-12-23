import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  escapeIcsText,
  foldIcsLine,
  exportInvoiceCalendarIcs,
} from "@/lib/export";

describe("exportInvoiceCalendarIcs (#1381)", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let click: ReturnType<typeof vi.fn>;
  let anchor: { href: string; download: string; style: { display: string }; click: ReturnType<typeof vi.fn> };
  let capturedBlob: Blob | null;
  let capturedText: string;

  beforeEach(() => {
    capturedBlob = null;
    capturedText = "";
    const OrigBlob = globalThis.Blob;
    vi.stubGlobal(
      "Blob",
      class extends OrigBlob {
        constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
          super(parts, options);
          capturedText = (parts || []).map((p) => String(p)).join("");
        }
      } as typeof Blob
    );
    createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return "blob:ics";
    });
    revokeObjectURL = vi.fn();
    click = vi.fn();
    anchor = { href: "", download: "", style: { display: "" }, click };
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    vi.stubGlobal("document", {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const invoice = {
    id: "inv-1",
    metadata: { invoiceNumber: "INV-001", amount: 1250, currency: "USDC" },
    terms: { repaymentDate: "2026-06-15T12:00:00Z", apr: 8.5 },
  };

  it("escapes commas, semicolons, backslashes, and newlines in text properties", async () => {
    exportInvoiceCalendarIcs({
      ...invoice,
      metadata: {
        ...invoice.metadata,
        invoiceNumber: "INV-001,semi;slash\\line\nnext",
      },
    });

    expect(capturedBlob).not.toBeNull();
    const text = capturedText;
    expect(text).toContain("SUMMARY:Invoice Repayment Due: INV-001\\,semi\\;slash\\\\line\\nnext");
    expect(text).toContain("DESCRIPTION:Repayment due for invoice INV-001\\,semi\\;slash\\\\line\\nnext.");
    // Raw separators must not appear unescaped in the property value.
    expect(text).not.toContain("INV-001,semi;slash");
  });

  it("folds long lines at 75 octets", async () => {
    const longNumber = "A".repeat(120);
    exportInvoiceCalendarIcs({
      ...invoice,
      metadata: { ...invoice.metadata, invoiceNumber: longNumber },
    });

    const text = capturedText;
    const lines = text.split("\r\n");
    for (const line of lines) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    // Folded continuation lines start with a single space.
    expect(lines.some((l) => l.startsWith(" "))).toBe(true);
    // Unfolding restores the original content.
    const unfolded = text.replace(/\r\n /g, "");
    expect(unfolded).toContain(`SUMMARY:Invoice Repayment Due: ${longNumber}`);
  });

  it("does not split multibyte characters when folding", () => {
    // "€" is 3 bytes in UTF-8; place it near the fold boundary.
    const prefix = "DESCRIPTION:";
    const body = "a".repeat(70 - prefix.length) + "€€€" + "b".repeat(20);
    const folded = foldIcsLine(prefix + body);
    const lines = folded.split("\r\n");
    for (const line of lines) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, "")).toBe(prefix + body);
  });

  it("aborts on invalid repayment date without creating a download", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    exportInvoiceCalendarIcs({
      ...invoice,
      terms: { ...invoice.terms, repaymentDate: "not-a-date" },
    });

    expect(warn).toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("escapeIcsText escapes the RFC 5545 text delimiters", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});
