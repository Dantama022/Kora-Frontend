import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_MARKETPLACE_CONTRACT_ID: "CCONTRACT",
    NEXT_PUBLIC_EVENTS_STREAM_URL: "",
    NEXT_PUBLIC_ENABLE_MOCK_DATA: false,
  },
}));

vi.mock("@/lib/stellar/client", () => ({
  getContractEvents: vi.fn(),
  subscribeContractEvents: vi.fn(),
  EVENT_POLL_FALLBACK_INTERVAL_MS: 5000,
  EVENT_STREAM_INTERVAL_MS: 1500,
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));

import { invalidateCachesForEvent } from "@/hooks/useContractEvents";
import { queryKeys } from "@/lib/queryKeys";
import { useInvoiceStore } from "@/store/invoiceStore";

function makeQueryClient() {
  return {
    invalidateQueries: vi.fn(),
    setQueryData: vi.fn(),
    setQueriesData: vi.fn(),
  } as any;
}

const baseEvent = {
  id: "evt-1",
  ledger: 1,
  ledgerClosedAt: new Date().toISOString(),
  contractId: "CCONTRACT",
  tokenId: "42",
  amount: 10,
  participantAddress: "GABC",
  rawTopics: [],
} as const;

describe("invalidateCachesForEvent", () => {
  beforeEach(() => {
    useInvoiceStore.setState({ invoices: [], invoicesByTokenId: {} } as any);
  });

  it("invalidates positions and invoice caches for yield_distributed", () => {
    const qc = makeQueryClient();
    invalidateCachesForEvent({ ...baseEvent, type: "yield_distributed" } as any, qc, vi.fn());

    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.invoices.detail("42") });
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.invoices.all });
    expect(qc.invalidateQueries).toHaveBeenCalledWith(
      expect.objectContaining({ predicate: expect.any(Function) })
    );

    const predCall = qc.invalidateQueries.mock.calls.find((c: any[]) => c[0]?.predicate);
    const pred = predCall[0].predicate;
    expect(pred({ queryKey: ["invoices", "positions", "mock", "GABC"] })).toBe(true);
    expect(pred({ queryKey: ["invoices", "detail", "mock", "42"] })).toBe(false);
  });

  it("includes yield_distributed in the handled event types (no throw, dedupe-safe id handled by hook)", () => {
    const qc = makeQueryClient();
    expect(() =>
      invalidateCachesForEvent({ ...baseEvent, type: "yield_distributed" } as any, qc, vi.fn())
    ).not.toThrow();
  });
});
