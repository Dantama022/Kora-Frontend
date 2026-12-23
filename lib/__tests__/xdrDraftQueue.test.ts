import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  enqueueSignedXdr,
  listQueuedXdrDrafts,
  removeQueuedXdrDraft,
  updateDraftAttempts,
  flushQueuedXdrDrafts,
  inspectSignedXdrEnvelope,
} from "../xdrDraftQueue";
import type { QueuedXdrDraft } from "../xdrDraftQueue";

const requests: QueuedXdrDraft[] = [];

function makeTxRequest<T>(result: T) {
  const req: any = { result, onsuccess: null, onerror: null };
  queueMicrotask(() => req.onsuccess?.());
  return req;
}

function makeTx() {
  const tx: any = { oncomplete: null, onerror: null, error: null };
  queueMicrotask(() => tx.oncomplete?.());
  return tx;
}

// Minimal in-memory IDB stand-in so the queue logic can be exercised without
// a real indexedDB implementation.
const fakeDB = {
  objectStoreNames: { contains: (name: string) => name === "drafts" },
  createObjectStore(_name: string) {
    return {};
  },
  transaction(_name: string, _mode: string) {
    const tx: any = { oncomplete: null, onerror: null, error: null };
    queueMicrotask(() => tx.oncomplete?.());
    return {
      get oncomplete() { return tx.oncomplete; },
      set oncomplete(v) { tx.oncomplete = v; },
      get onerror() { return tx.onerror; },
      set onerror(v) { tx.onerror = v; },
      get error() { return tx.error; },
      objectStore: () => ({
        put: (d: QueuedXdrDraft) => {
          const i = requests.findIndex((r) => r.id === d.id);
          if (i === -1) requests.push(d);
          else requests[i] = d;
          return {};
        },
        getAll: () => makeTxRequest([...requests]),
        get: (id: string) => makeTxRequest(requests.find((r) => r.id === id)),
        delete: (id: string) => {
          const i = requests.findIndex((r) => r.id === id);
          if (i !== -1) requests.splice(i, 1);
          return {};
        },
      }),
    };
  },
};

const originalIndexedDB = globalThis.indexedDB;

function makeSignedXdr(opts?: { maxTime?: number; withTimeBounds?: boolean }): string {
  const kp = StellarSdk.Keypair.random();
  const account = new StellarSdk.Account(kp.publicKey(), "0");
  const builder = new StellarSdk.TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: StellarSdk.Networks.TESTNET,
  }).addOperation(StellarSdk.Operation.manageData({ name: "x", value: "y" }));

  if (opts?.withTimeBounds === false) {
    builder.setTimeout(0);
  } else if (typeof opts?.maxTime === "number") {
    builder.setTimebounds(0, opts.maxTime);
  } else {
    builder.setTimeout(0);
  }

  const tx = builder.build();
  tx.sign(kp);
  return tx.toXDR();
}

beforeEach(() => {
  requests.length = 0;
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open: () => {
        const req: any = { result: fakeDB, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    } as IDBFactory,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: originalIndexedDB,
  });
});

describe("xdrDraftQueue (Issue #922)", () => {
  it("enqueues, lists, and removes a signed XDR draft", async () => {
    const xdr = makeSignedXdr();
    const draft = await enqueueSignedXdr(xdr, { type: "fundInvoice" });
    expect(draft.signedXdr).toBe(xdr);
    expect(draft.attempts).toBe(0);

    const listed = await listQueuedXdrDrafts();
    expect(listed.length).toBe(1);
    expect(listed[0].id).toBe(draft.id);

    await removeQueuedXdrDraft(draft.id);
    expect((await listQueuedXdrDrafts()).length).toBe(0);
  });

  it("updates attempts and nextRetryAt for an existing draft", async () => {
    const draft = await enqueueSignedXdr(makeSignedXdr());
    await updateDraftAttempts(draft.id, 3, Date.now() + 60000);
    const [updated] = await listQueuedXdrDrafts();
    expect(updated.attempts).toBe(3);
    expect(updated.nextRetryAt).toBeGreaterThan(draft.queuedAt);
  });

  it("flushQueuedXdrDrafts removes succeeded drafts and keeps failed ones", async () => {
    const a = makeSignedXdr();
    const b = makeSignedXdr();
    await enqueueSignedXdr(a);
    await enqueueSignedXdr(b);

    const result = await flushQueuedXdrDrafts(async (draft) => {
      if (draft.signedXdr === b) throw new Error("boom");
    });

    expect(result.succeeded).toHaveLength(1);
    expect(result.failed).toHaveLength(1);
    const remaining = await listQueuedXdrDrafts();
    expect(remaining.length).toBe(1);
    expect(remaining[0].signedXdr).toBe(b);
  });
});

describe("xdrDraftQueue expiry (Issue #1375)", () => {
  it("marks expired envelope as expired and does not submit on flush", async () => {
    const expiredXdr = makeSignedXdr({ maxTime: Math.floor(Date.now() / 1000) - 60 });
    const draft = await enqueueSignedXdr(expiredXdr, { type: "fundInvoice" });
    expect(draft.status).toBe("expired");
    expect(draft.expiresAt).toBeGreaterThan(0);

    let submitted = 0;
    const result = await flushQueuedXdrDrafts(async () => { submitted++; });
    expect(submitted).toBe(0);
    expect(result.expired).toEqual([draft.id]);
    const [stored] = await listQueuedXdrDrafts();
    expect(stored.status).toBe("expired");
  });

  it("keeps valid (unexpired) draft submittable", async () => {
    const validXdr = makeSignedXdr({ maxTime: Math.floor(Date.now() / 1000) + 3600 });
    const draft = await enqueueSignedXdr(validXdr);
    expect(draft.status).toBe("pending");

    const result = await flushQueuedXdrDrafts(async () => {});
    expect(result.succeeded).toEqual([draft.id]);
    expect(await listQueuedXdrDrafts()).toHaveLength(0);
  });

  it("treats envelope with no time bounds as pending", async () => {
    const noBounds = makeSignedXdr({ withTimeBounds: false });
    const inspection = inspectSignedXdrEnvelope(noBounds);
    expect(inspection.status).toBe("pending");
    const draft = await enqueueSignedXdr(noBounds);
    expect(draft.status).toBe("pending");
  });

  it("marks unparseable XDR as invalid", async () => {
    const inspection = inspectSignedXdrEnvelope("NOT_AN_XDR");
    expect(inspection.status).toBe("invalid");
    const draft = await enqueueSignedXdr("NOT_AN_XDR");
    expect(draft.status).toBe("invalid");

    const result = await flushQueuedXdrDrafts(async () => {
      throw new Error("should not submit");
    });
    expect(result.invalid).toEqual([draft.id]);
  });
});
