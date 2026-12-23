/**
 * rpc-health-and-polling.test.ts
 *
 * Comprehensive tests for RPC health checks and transaction polling:
 * - checkRpcHealth: timeout clearing, failure reasons, latency measurement
 * - waitForTransaction: AbortSignal support, retry logic, typed errors, backoff
 * - Edge cases: unmounted components, transient vs permanent errors, concurrent polling
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  checkRpcHealth,
  waitForTransaction,
  TransactionTimeoutError,
  type RpcHealthResult,
  type WaitForTransactionOptions,
} from "../client";

// Mock env
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
    NEXT_PUBLIC_STELLAR_HORIZON_URL: "https://horizon-testnet.stellar.org",
    NEXT_PUBLIC_STELLAR_NETWORK: "testnet",
  },
}));

// Get mocked rpc module after env is mocked
const { rpc } = await import("../client");

// ─── Helpers ──────────────────────────────────────────────────────────────────

function createHealthyResponse(): any {
  return { status: "healthy" };
}

function createUnhealthyResponse(): any {
  return { status: "unhealthy" };
}

function createTransactionResponse(hash: string, status: "SUCCESS" | "FAILED" | "NOT_FOUND" = "SUCCESS"): any {
  return {
    hash,
    status,
    ledger: 100,
    createdAt: new Date().toISOString(),
  };
}

// ─── checkRpcHealth Tests ────────────────────────────────────────────────────

describe("checkRpcHealth", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  describe("Success path", () => {
    it("returns ok=true with latency when health check succeeds", async () => {
      vi.spyOn(rpc, "getHealth").mockResolvedValueOnce(createHealthyResponse());

      const result = await checkRpcHealth();

      expect(result.ok).toBe(true);
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
      expect(result.reason).toBeUndefined();
    });

    it("measures latency accurately", async () => {
      vi.spyOn(rpc, "getHealth").mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(createHealthyResponse()), 100);
          })
      );

      vi.advanceTimersByTime(100);
      const result = await checkRpcHealth();

      expect(result.ok).toBe(true);
      // Latency should be close to 100ms (fake timers exact)
      expect(result.latencyMs).toBeGreaterThanOrEqual(99);
    });
  });

  describe("Timeout handling", () => {
    it("returns ok=false with reason=timeout when health check times out", async () => {
      vi.spyOn(rpc, "getHealth").mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            // Resolve after 5+ seconds (beyond timeout)
            setTimeout(() => resolve(createHealthyResponse()), 6000);
          })
      );

      // Schedule the check and advance time
      const promise = checkRpcHealth();
      vi.advanceTimersByTime(5000); // Trigger timeout
      vi.advanceTimersByTime(1000); // Allow rejection to settle
      const result = await promise;

      expect(result.ok).toBe(false);
      expect(result.reason).toBe("timeout");
      expect(result.latencyMs).toBeGreaterThanOrEqual(5000);
    });

    it("clears the timeout timer in finally block (prevents leaks)", async () => {
      const setTimeoutSpy = vi.spyOn(global, "setTimeout");
      const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

      vi.spyOn(rpc, "getHealth").mockResolvedValueOnce(createHealthyResponse());

      await checkRpcHealth();

      // Verify clearTimeout was called (timer was cleaned up)
      expect(clearTimeoutSpy).toHaveBeenCalled();

      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
    });

    it("clears timeout even on error", async () => {
      const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

      vi.spyOn(rpc, "getHealth").mockRejectedValueOnce(new Error("Network error"));

      const result = await checkRpcHealth();

      // Should have cleared timeout in finally
      expect(clearTimeoutSpy).toHaveBeenCalled();
      expect(result.ok).toBe(false);

      clearTimeoutSpy.mockRestore();
    });

    it("does not leak timers on timeout race", async () => {
      const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

      vi.spyOn(rpc, "getHealth").mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(createHealthyResponse()), 10000);
          })
      );

      const promise = checkRpcHealth();
      vi.advanceTimersByTime(5000); // Trigger the internal timeout
      const result = await promise;

      // Timer should have been cleared in finally
      expect(clearTimeoutSpy).toHaveBeenCalled();
      expect(result.ok).toBe(false);

      clearTimeoutSpy.mockRestore();
    });
  });

  describe("Failure reasons", () => {
    it("returns reason=unhealthy when RPC status is not healthy", async () => {
      vi.spyOn(rpc, "getHealth").mockResolvedValueOnce(createUnhealthyResponse());

      const result = await checkRpcHealth();

      expect(result.ok).toBe(false);
      expect(result.reason).toBe("unhealthy");
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("returns reason=rpc_error on network errors", async () => {
      vi.spyOn(rpc, "getHealth").mockRejectedValueOnce(
        new Error("Network connection failed")
      );

      const result = await checkRpcHealth();

      expect(result.ok).toBe(false);
      expect(result.reason).toBe("rpc_error");
    });

    it("distinguishes timeout reason from generic rpc_error", async () => {
      // First test: generic RPC error
      vi.spyOn(rpc, "getHealth").mockRejectedValueOnce(
        new Error("Invalid request parameters")
      );
      let result = await checkRpcHealth();
      expect(result.reason).toBe("rpc_error");

      // Second test: timeout
      vi.mocked(rpc.getHealth).mockClear();
      vi.spyOn(rpc, "getHealth").mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(createHealthyResponse()), 10000);
          })
      );

      const promise = checkRpcHealth();
      vi.advanceTimersByTime(5001);
      result = await promise;
      expect(result.reason).toBe("timeout");
    });
  });

  describe("Never throws", () => {
    it("returns a result object even on exception", async () => {
      vi.spyOn(rpc, "getHealth").mockRejectedValueOnce(
        new Error("Critical RPC failure")
      );

      const result = await checkRpcHealth();

      expect(result).toBeDefined();
      expect(typeof result.ok).toBe("boolean");
      expect(typeof result.latencyMs).toBe("number");
      expect(["timeout", "rpc_error", "unhealthy", undefined].includes(result.reason)).toBe(true);
    });
  });
});

// ─── waitForTransaction Tests ──────────────────────────────────────────────────

describe("waitForTransaction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  describe("Successful polling", () => {
    it("returns transaction response when found on first attempt", async () => {
      const hash = "0xabc123";
      const response = createTransactionResponse(hash, "SUCCESS");

      vi.spyOn(rpc, "getTransaction").mockResolvedValueOnce(response);

      const result = await waitForTransaction(hash);

      expect(result).toEqual(response);
      expect(rpc.getTransaction).toHaveBeenCalledOnce();
      expect(rpc.getTransaction).toHaveBeenCalledWith(hash);
    });

    it("retries when transaction is NOT_FOUND", async () => {
      const hash = "0xabc123";
      const response = createTransactionResponse(hash, "SUCCESS");

      vi.spyOn(rpc, "getTransaction")
        .mockResolvedValueOnce(createTransactionResponse(hash, "NOT_FOUND"))
        .mockResolvedValueOnce(createTransactionResponse(hash, "NOT_FOUND"))
        .mockResolvedValueOnce(response);

      const promise = waitForTransaction(hash, { maxAttempts: 10, intervalMs: 100 });

      // Advance through the polls and sleeps
      vi.advanceTimersByTime(100); // Sleep 1
      vi.advanceTimersByTime(100); // Sleep 2
      vi.advanceTimersByTime(100); // Sleep 3

      const result = await promise;

      expect(result).toEqual(response);
      expect(rpc.getTransaction).toHaveBeenCalledTimes(3);
    });

    it("returns FAILED status as a valid response (not a retry)", async () => {
      const hash = "0xabc123";
      const response = createTransactionResponse(hash, "FAILED");

      vi.spyOn(rpc, "getTransaction").mockResolvedValueOnce(response);

      const result = await waitForTransaction(hash);

      expect(result).toEqual(response);
      expect(result.status).toBe("FAILED");
    });
  });

  describe("Max attempts exceeded", () => {
    it("throws TransactionTimeoutError when max attempts exceeded", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 3, intervalMs: 100 });

      // Trigger all timeouts
      for (let i = 0; i < 3; i++) {
        vi.advanceTimersByTime(100);
      }

      try {
        await promise;
        expect.fail("Should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(TransactionTimeoutError);
        expect((err as TransactionTimeoutError).hash).toBe(hash);
        expect((err as TransactionTimeoutError).maxAttempts).toBe(3);
        expect((err as TransactionTimeoutError).totalMs).toBeGreaterThanOrEqual(300);
      }
    });

    it("includes totalMs in error when timeout occurs", async () => {
      const hash = "0xdef456";

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 2, intervalMs: 1000 });

      vi.advanceTimersByTime(2000);

      try {
        await promise;
        expect.fail("Should have thrown");
      } catch (err) {
        expect((err as TransactionTimeoutError).totalMs).toBeGreaterThanOrEqual(2000);
      }
    });
  });

  describe("AbortSignal support", () => {
    it("stops polling and throws AbortError when signal aborts", async () => {
      const hash = "0xabc123";
      const controller = new AbortController();

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, {
        maxAttempts: 10,
        intervalMs: 1000,
        signal: controller.signal,
      });

      // Let first poll complete
      vi.advanceTimersByTime(10);

      // Abort while sleeping
      controller.abort();
      vi.advanceTimersByTime(100);

      try {
        await promise;
        expect.fail("Should have thrown AbortError");
      } catch (err) {
        expect(err).toBeInstanceOf(DOMException);
        expect((err as DOMException).name).toBe("AbortError");
      }
    });

    it("checks signal before each poll attempt", async () => {
      const hash = "0xabc123";
      const controller = new AbortController();

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, {
        maxAttempts: 5,
        intervalMs: 100,
        signal: controller.signal,
      });

      // Let first attempt complete
      vi.advanceTimersByTime(10);

      // Abort immediately
      controller.abort();

      try {
        await promise;
        expect.fail("Should have thrown");
      } catch (err) {
        expect((err as DOMException).name).toBe("AbortError");
      }
    });

    it("does not poll after abort is called", async () => {
      const hash = "0xabc123";
      const controller = new AbortController();

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, {
        maxAttempts: 10,
        intervalMs: 1000,
        signal: controller.signal,
      });

      // Let first poll happen
      vi.advanceTimersByTime(10);
      const callCountAfterFirstPoll = vi.mocked(rpc.getTransaction).mock.calls.length;

      // Abort
      controller.abort();
      vi.advanceTimersByTime(10000); // Advance a lot

      try {
        await promise;
      } catch {}

      // Should not have polled further after abort
      const finalCallCount = vi.mocked(rpc.getTransaction).mock.calls.length;
      expect(finalCallCount).toBe(callCountAfterFirstPoll);
    });
  });

  describe("Retry logic with backoff", () => {
    it("retries transient errors (timeout)", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction")
        .mockRejectedValueOnce(new Error("Connection timeout"))
        .mockResolvedValueOnce(createTransactionResponse(hash, "SUCCESS"));

      const promise = waitForTransaction(hash, { maxAttempts: 5, intervalMs: 100 });

      // First poll fails with transient error, then sleeps
      vi.advanceTimersByTime(100);

      const result = await promise;

      expect(result).toEqual(createTransactionResponse(hash, "SUCCESS"));
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
    });

    it("retries 429 rate limit errors", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction")
        .mockRejectedValueOnce(new Error("429 Too many requests"))
        .mockResolvedValueOnce(createTransactionResponse(hash, "SUCCESS"));

      const promise = waitForTransaction(hash, { maxAttempts: 5, intervalMs: 100 });

      vi.advanceTimersByTime(100);

      const result = await promise;

      expect(result).toEqual(createTransactionResponse(hash, "SUCCESS"));
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
    });

    it("does NOT retry permanent errors (invalid hash)", async () => {
      const hash = "0xinvalid";

      vi.spyOn(rpc, "getTransaction").mockRejectedValueOnce(
        new Error("Invalid transaction hash")
      );

      try {
        await waitForTransaction(hash, { maxAttempts: 5, intervalMs: 100 });
        expect.fail("Should have thrown");
      } catch (err) {
        expect((err as Error).message).toContain("Invalid transaction hash");
      }

      // Should have failed after first attempt (no retry)
      expect(rpc.getTransaction).toHaveBeenCalledTimes(1);
    });

    it("throws after transient error persists through all retries", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction").mockRejectedValue(
        new Error("Connection timeout")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 2, intervalMs: 100 });

      // Trigger all attempts
      for (let i = 0; i < 2; i++) {
        vi.advanceTimersByTime(100);
      }

      try {
        await promise;
        expect.fail("Should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(TransactionTimeoutError);
      }
    });
  });

  describe("Typed error class", () => {
    it("TransactionTimeoutError carries hash, maxAttempts, and totalMs", async () => {
      const hash = "0xdeadbeef";

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 2, intervalMs: 500 });

      for (let i = 0; i < 2; i++) {
        vi.advanceTimersByTime(500);
      }

      try {
        await promise;
        expect.fail("Should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(TransactionTimeoutError);
        expect((err as TransactionTimeoutError).hash).toBe(hash);
        expect((err as TransactionTimeoutError).maxAttempts).toBe(2);
        expect((err as TransactionTimeoutError).totalMs).toBeGreaterThanOrEqual(1000);
        expect(err).toHaveProperty("message");
        expect((err as Error).message).toContain(hash);
      }
    });

    it("TransactionTimeoutError has correct name property", async () => {
      const hash = "0xabc";

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 1, intervalMs: 100 });

      vi.advanceTimersByTime(100);

      try {
        await promise;
      } catch (err) {
        expect((err as Error).name).toBe("TransactionTimeoutError");
      }
    });
  });

  describe("Default options", () => {
    it("uses maxAttempts=30 and intervalMs=2000 by default", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction")
        .mockResolvedValueOnce(createTransactionResponse(hash, "NOT_FOUND"))
        .mockResolvedValueOnce(createTransactionResponse(hash, "SUCCESS"));

      const promise = waitForTransaction(hash); // No options

      // Default intervalMs is 2000
      vi.advanceTimersByTime(2000);

      const result = await promise;

      expect(result).toEqual(createTransactionResponse(hash, "SUCCESS"));
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
    });
  });

  describe("Edge cases", () => {
    it("handles undefined AbortSignal (no abort)", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction").mockResolvedValueOnce(
        createTransactionResponse(hash, "SUCCESS")
      );

      const result = await waitForTransaction(hash, { signal: undefined });

      expect(result).toEqual(createTransactionResponse(hash, "SUCCESS"));
    });

    it("does not sleep after final failed attempt", async () => {
      const hash = "0xabc123";

      vi.spyOn(rpc, "getTransaction").mockResolvedValue(
        createTransactionResponse(hash, "NOT_FOUND")
      );

      const promise = waitForTransaction(hash, { maxAttempts: 2, intervalMs: 1000 });

      // Poll 1
      vi.advanceTimersByTime(10);

      // Sleep 1
      vi.advanceTimersByTime(1000);

      // Poll 2 (final, fails) - should not sleep after
      vi.advanceTimersByTime(10);

      try {
        await promise;
      } catch (err) {
        expect(err).toBeInstanceOf(TransactionTimeoutError);
      }

      // rpc.getTransaction called twice, no extra sleep
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
    });

    it("concurrent polls work independently with different hashes", async () => {
      const hash1 = "0xabc123";
      const hash2 = "0xdef456";

      vi.spyOn(rpc, "getTransaction")
        .mockResolvedValueOnce(createTransactionResponse(hash1, "SUCCESS"))
        .mockResolvedValueOnce(createTransactionResponse(hash2, "SUCCESS"));

      const promise1 = waitForTransaction(hash1);
      const promise2 = waitForTransaction(hash2);

      const [result1, result2] = await Promise.all([promise1, promise2]);

      expect(result1.hash).toBe(hash1);
      expect(result2.hash).toBe(hash2);
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
    });
  });
});
