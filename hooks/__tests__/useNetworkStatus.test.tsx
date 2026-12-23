import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const checkRpcHealth = vi.fn(async () => ({ ok: true, latencyMs: 10 }));
const horizonLedgersCall = vi.fn(async () => ({}));
const horizonLedgers = vi.fn(() => ({ limit: vi.fn(() => ({ call: horizonLedgersCall })) }));

vi.mock("@/lib/stellar/client", () => ({
  checkRpcHealth: () => checkRpcHealth(),
  horizon: { ledgers: () => horizonLedgers() },
}));

import { useNetworkStatus } from "@/hooks/useNetworkStatus";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useNetworkStatus visibility handling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    checkRpcHealth.mockClear();
    horizonLedgers.mockClear();
    horizonLedgersCall.mockClear();
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not poll while tab is hidden and refreshes immediately on visible", async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });

    renderHook(() => useNetworkStatus());

    // No initial check while hidden.
    await act(async () => {});
    expect(checkRpcHealth).not.toHaveBeenCalled();

    // Advance time - still hidden, should not poll.
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(checkRpcHealth).not.toHaveBeenCalled();

    // Becoming visible triggers an immediate check.
    await act(async () => {
      setVisibility("visible");
    });
    expect(checkRpcHealth).toHaveBeenCalledTimes(1);

    // Interval resumes after visible.
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(checkRpcHealth).toHaveBeenCalledTimes(2);
  });

  it("pauses polling on hide and resumes on show", async () => {
    renderHook(() => useNetworkStatus());
    await act(async () => {}); // initial check
    expect(checkRpcHealth).toHaveBeenCalledTimes(1);

    await act(async () => {
      setVisibility("hidden");
    });

    await act(async () => {
      vi.advanceTimersByTime(180_000);
    });
    // No new calls while hidden.
    expect(checkRpcHealth).toHaveBeenCalledTimes(1);

    await act(async () => {
      setVisibility("visible");
    });
    // Immediate refresh on return.
    expect(checkRpcHealth).toHaveBeenCalledTimes(2);
  });

  it("removes visibility listener on unmount", async () => {
    const addSpy = vi.spyOn(document, "addEventListener");
    const removeSpy = vi.spyOn(document, "removeEventListener");

    const { unmount } = renderHook(() => useNetworkStatus());
    await act(async () => {});

    const added = addSpy.mock.calls.filter((c) => c[0] === "visibilitychange");
    expect(added.length).toBeGreaterThan(0);

    unmount();

    const removed = removeSpy.mock.calls.filter((c) => c[0] === "visibilitychange");
    expect(removed.length).toBeGreaterThan(0);
  });
});
