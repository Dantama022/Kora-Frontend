import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useQueryClient } from "@tanstack/react-query";
import { Keypair } from "@stellar/stellar-sdk";
import type { WalletBalance, WalletNetwork, WalletProvider } from "@/types";
import { env } from "@/lib/env";
import { isValidStellarAddress } from "@/lib/utils";
import { createPersistentJSONStorage } from "./storageAdapter";

const EMPTY_BALANCE: WalletBalance = {
  xlm: "0",
  usdc: "0",
  eurc: "0",
};

/** Session expires after 24 hours of inactivity. Change this constant to adjust. */
export const SESSION_EXPIRY_MS = 24 * 60 * 60 * 1000;

/** Wallet ownership verification expires 1 hour after it was granted. */
export const VERIFICATION_EXPIRY_MS = 60 * 60 * 1000;

/**
 * Clears all address-scoped caches: TanStack Query, zustand persisted data,
 * and IndexedDB marketplace cache. Call on disconnect and session expiry.
 */
export function clearAllUserState(address?: string | null) {
  // Clear localStorage wallet data
  if (typeof window !== "undefined") {
    localStorage.removeItem("kora-wallet");
    // Clear position listing cache
    localStorage.removeItem("kora-position-listings");
    // Clear IndexedDB marketplace cache
    try {
      const dbs = indexedDB.databases?.();
      if (dbs) {
        dbs.then((databases) => {
          databases.forEach((db) => {
            if (db.name?.includes("marketplace") || db.name?.includes("tanstack")) {
              indexedDB.deleteDatabase(db.name);
            }
          });
        });
      }
    } catch {
      // Best-effort — ignore errors
    }
  }
}

export function getConfiguredNetwork(): WalletNetwork {
  return (env.NEXT_PUBLIC_STELLAR_NETWORK as WalletNetwork) || "testnet";
}

/** Signed label attestation for tamper detection */
export type SignedLabel = {
  address: string;
  label: string;
  signature: string;
  signedAt: number;
};

/**
 * Canonical signed payload format (v1):
 *
 *   `kora-label:v1:{address}:{label}:{signedAt}`
 *
 * - `address` is the Stellar G-address that owns the label (the signer).
 * - `label` is the exact contact label text (rejected when empty/whitespace).
 * - `signedAt` is a unix-ms timestamp binding the signature to one moment.
 *
 * The message is UTF-8 encoded and signed with the owning key's Ed25519
 * secret key; `signature` is the 64-byte signature hex-encoded (128 chars).
 *
 * Legacy attestations signed as `kora-label:{address}:{label}` (no version
 * or timestamp) are still verified cryptographically so genuinely signed
 * entries keep working. Anything that is not a valid Ed25519 signature
 * from the claimed address — including the old random-hex placeholders —
 * fails closed and must be treated as untrusted.
 */
export const LABEL_MESSAGE_V1_PREFIX = "kora-label:v1:";

/** Legacy message format (no version/timestamp); verified, not minted. */
export function buildLabelMessage(address: string, label: string): string {
  return `kora-label:${address}:${label}`;
}

/**
 * Check if an address book entry has a cryptographically verified label.
 * Returns true if signedLabel exists and passes cryptographic verification.
 */
export function isLabelVerified(entry: { label: string; signedLabel?: SignedLabel }): boolean {
  if (!entry.signedLabel) return false;
  return verifySignedLabel(entry.signedLabel);
}

/** Verify a single Ed25519 signature over `message` against a G-address. Fails closed. */
function verifyEd25519(address: string, message: string, signatureHex: string): boolean {
  try {
    const keypair = Keypair.fromPublicKey(address);
    return keypair.verify(Buffer.from(message, "utf8"), Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** Timestamp-bound v1 message: `kora-label:v1:{address}:{label}:{signedAt}`. */
export function buildLabelMessageV1(address: string, label: string, signedAt: number): string {
  return `${LABEL_MESSAGE_V1_PREFIX}${address}:${label}:${signedAt}`;
}

/** Verify a signed label attestation with Ed25519 against the claimed address.
 * Tries the v1 payload first, then the legacy payload.
 *
 * Fails closed on: missing/whitespace labels, malformed addresses,
 * non-hex or wrong-length signatures, wrong-key signatures, mutated
 * labels, non-finite timestamps, and timestamps outside the 30-day window
 * (1-minute future skew tolerated).
 */
export function verifySignedLabel(attestation: SignedLabel): boolean {
  try {
    if (!attestation || typeof attestation !== "object") return false;
    if (!attestation.address || !attestation.label || !attestation.signature) return false;
    if (!/^G[A-Z2-7]{55}$/.test(attestation.address)) return false;
    if (!attestation.label.trim()) return false;
    if (!/^[a-fA-F0-9]{128}$/.test(attestation.signature)) return false;
    if (!Number.isFinite(attestation.signedAt)) return false;

    const now = Date.now();
    const maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
    const maxFuture = 60 * 1000; // clock skew tolerance
    if (attestation.signedAt > now + maxFuture || now - attestation.signedAt > maxAge) return false;

    const signature = attestation.signature.toLowerCase();
    // Current format first; fall back to the legacy format for entries
    // signed before timestamps were bound into the payload.
    return (
      verifyEd25519(
        attestation.address,
        buildLabelMessageV1(attestation.address, attestation.label, attestation.signedAt),
        signature
      ) ||
      verifyEd25519(attestation.address, buildLabelMessage(attestation.address, attestation.label), signature)
    );
  } catch {
    return false;
  }
}

/** True when an attestation predates cryptographic verification (fails real verify). */
export function isLegacyAttestation(attestation: SignedLabel | undefined): boolean {
  if (!attestation) return false;
  return !verifySignedLabel(attestation);
}

/**
 * Drop `signedLabel`s that fail cryptographic verification (forged, copied,
 * or pre-verification placeholders). Returns the pruned entries — call on
 * load/rehydrate so no production path trusts length-only attestations.
 */
export function pruneInvalidSignedLabels<
  T extends { signedLabel?: SignedLabel },
>(entries: T[]): T[] {
  return entries.map((e) =>
    e.signedLabel && !verifySignedLabel(e.signedLabel)
      ? { ...e, signedLabel: undefined }
      : e
  );
}

/** Max label length for address book entries/groups (defensive bound). */
export const ADDRESS_BOOK_LABEL_MAX_LENGTH = 64;

export const WALLET_STORE_VERSION = 1;

type PersistedAddressBookEntry = {
  id: string;
  address: string;
  label: string;
  signedLabel?: SignedLabel;
  isFavorite?: boolean;
  groupIds?: string[];
};

type PersistedAddressBookGroup = {
  id: string;
  name: string;
  favorite?: boolean;
};

type PersistedWalletState = {
  address?: string | null;
  publicKey?: string | null;
  provider?: WalletProvider | null;
  network?: WalletNetwork;
  isVerified?: boolean;
  verifiedAt?: number | null;
  lastActivityAt?: number | null;
  addressBook?: unknown;
  addressBookGroups?: unknown;
  walletPassphrase?: string | null;
  diagnosticsImport?: string | null;
  kycStatus?: WalletStoreState["kycStatus"];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function sanitizeLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, ADDRESS_BOOK_LABEL_MAX_LENGTH);
}

function sanitizeSignedLabel(value: unknown): SignedLabel | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (
    typeof v.address !== "string" ||
    typeof v.label !== "string" ||
    typeof v.signature !== "string" ||
    typeof v.signedAt !== "number" ||
    !Number.isFinite(v.signedAt)
  ) {
    return undefined;
  }
  const candidate: SignedLabel = {
    address: v.address,
    label: v.label,
    signature: v.signature,
    signedAt: v.signedAt,
  };
  return verifySignedLabel(candidate) ? candidate : undefined;
}

export function sanitizeAddressBookEntry(value: unknown): PersistedAddressBookEntry | null {
  const v = asRecord(value);
  const address = typeof v.address === "string" ? v.address.trim() : "";
  if (!address || !isValidStellarAddress(address)) return null;

  const idRaw = v.id;
  const id =
    typeof idRaw === "string" && idRaw.trim()
      ? idRaw
      : typeof idRaw === "number" && Number.isFinite(idRaw)
        ? String(idRaw)
        : `addr-${address}`;

  const entry: PersistedAddressBookEntry = {
    id,
    address,
    label: sanitizeLabel(v.label),
  };

  const signedLabel = sanitizeSignedLabel(v.signedLabel);
  if (signedLabel) entry.signedLabel = signedLabel;

  if (typeof v.isFavorite === "boolean") entry.isFavorite = v.isFavorite;

  if (Array.isArray(v.groupIds)) {
    entry.groupIds = v.groupIds.filter((g): g is string => typeof g === "string" && g.trim().length > 0);
  }

  return entry;
}

export function sanitizeAddressBookGroup(value: unknown): PersistedAddressBookGroup | null {
  const v = asRecord(value);
  const name = sanitizeLabel(v.name);
  if (!name) return null;
  const idRaw = v.id;
  const id =
    typeof idRaw === "string" && idRaw.trim()
      ? idRaw
      : typeof idRaw === "number" && Number.isFinite(idRaw)
        ? String(idRaw)
        : `group-${name.toLowerCase()}`;
  const group: PersistedAddressBookGroup = { id, name };
  if (typeof v.favorite === "boolean") group.favorite = v.favorite;
  return group;
}

export function sanitizeAddressBook(value: unknown): PersistedAddressBookEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: PersistedAddressBookEntry[] = [];
  for (const item of value) {
    const entry = sanitizeAddressBookEntry(item);
    if (!entry) continue;
    const key = entry.address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

export function sanitizeAddressBookGroups(value: unknown): PersistedAddressBookGroup[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: PersistedAddressBookGroup[] = [];
  for (const item of value) {
    const group = sanitizeAddressBookGroup(item);
    if (!group) continue;
    const key = group.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(group);
  }
  return out;
}

function sanitizeKycStatus(value: unknown): WalletStoreState["kycStatus"] {
  return value === "pending" || value === "verified" || value === "rejected" || value === "none"
    ? value
    : "none";
}

function sanitizeNetwork(value: unknown): WalletNetwork {
  return value === "mainnet" || value === "testnet" || value === "futurenet" || value === "local"
    ? value
    : getConfiguredNetwork();
}

export function migrateWalletPersistedState(
  persisted: unknown,
  version: number
): Partial<WalletStoreState> {
  if (version > WALLET_STORE_VERSION) {
    return {
      addressBook: [],
      addressBookGroups: [],
      kycStatus: "none",
    };
  }

  const raw = asRecord(persisted) as PersistedWalletState;
  // Corrupt/non-object payloads are treated as empty and reset to safe defaults.
  const source = persisted !== null && typeof persisted === "object" ? raw : ({} as PersistedWalletState);

  const address =
    typeof source.address === "string" && source.address.trim() ? source.address : null;
  const publicKey =
    typeof source.publicKey === "string" && source.publicKey.trim() ? source.publicKey : null;
  const provider =
    source.provider === "freighter" ||
    source.provider === "xBull" ||
    source.provider === "albedo" ||
    source.provider === "lobstr" ||
    source.provider === "hana"
      ? source.provider
      : null;

  return {
    address,
    publicKey,
    provider,
    network: sanitizeNetwork(source.network),
    isVerified: typeof source.isVerified === "boolean" ? source.isVerified : false,
    verifiedAt:
      typeof source.verifiedAt === "number" && Number.isFinite(source.verifiedAt)
        ? source.verifiedAt
        : null,
    lastActivityAt:
      typeof source.lastActivityAt === "number" && Number.isFinite(source.lastActivityAt)
        ? source.lastActivityAt
        : null,
    addressBook: sanitizeAddressBook(source.addressBook),
    addressBookGroups: sanitizeAddressBookGroups(source.addressBookGroups),
    walletPassphrase:
      typeof source.walletPassphrase === "string" ? source.walletPassphrase : null,
    diagnosticsImport:
      typeof source.diagnosticsImport === "string" ? source.diagnosticsImport : null,
    kycStatus: sanitizeKycStatus(source.kycStatus),
  };
}


type WalletStoreState = {
  status: "disconnected" | "connecting" | "connected";
  address: string | null;
  publicKey: string | null;
  isConnected: boolean;
  provider: WalletProvider | null;
  network: WalletNetwork;
  balance: WalletBalance | null;
  isVerified: boolean;
  verifiedAt: number | null;
  lastActivityAt: number | null;
  addressBook: { id: string; address: string; label: string; signedLabel?: SignedLabel }[];
  walletPassphrase: string | null;
  diagnosticsImport: string | null;
  /**
   * Tracks whether the in-memory StellarWalletsKit session is active.
   *
   * After a page refresh the kit singleton is destroyed and must call
   * getPublicKey() again before signing works.  This flag starts as `false`
   * on every page load; `useWallet` sets it to `true` once silent reconnect
   * succeeds, or `null` when the reconnect attempt is still pending.
   *
   * - `null`  → reconnect in-progress (show spinner / loading state)
   * - `false` → kit session absent (stale — show reconnect prompt)
   * - `true`  → kit session active (fully operational)
   */
  kitSessionActive: boolean | null;
  kycStatus: "none" | "pending" | "verified" | "rejected";
  /** Read-only watch mode — pasted G-address without wallet signing. */
  isWatchMode: boolean;
};

type WalletStoreActions = {
  connect: (provider: WalletProvider, address: string, publicKey: string, walletPassphrase?: string) => void;
  disconnect: () => void;
  setBalance: (balance: WalletBalance) => void;
  setVerified: (isVerified: boolean, verifiedAt?: number) => void;
  clearVerification: () => void;
  isVerificationExpired: () => boolean;
  isWrongNetwork: () => boolean;
  hasPassphraseMismatch: () => boolean;
  updateActivity: () => void;
  isSessionExpired: () => boolean;
  /** Mark the in-memory kit session as active/inactive/pending. */
  setKitSessionActive: (active: boolean | null) => void;
  addAddressBookEntry: (address: string, label?: string, signedLabel?: SignedLabel) => void;
  updateAddressBookEntry: (id: string, updates: { address?: string; label?: string; signedLabel?: SignedLabel | null }) => void;
  removeAddressBookEntry: (id: string) => void;
  setDiagnosticsImport: (payload: string | null) => void;
  toggleAddressBookFavorite: (id: string) => void;
  addAddressBookGroup: (name: string) => void;
  updateAddressBookGroup: (id: string, updates: { name?: string; favorite?: boolean }) => void;
  removeAddressBookGroup: (id: string) => void;
  /** Enter read-only watch mode for a given address (no wallet required). */
  enterWatchMode: (address: string) => void;
  /** Exit watch mode and fully disconnect. */
  exitWatchMode: () => void;
  /**
   * Switches active account without full disconnect; clears verification & resets balance.
   */
  switchAccount: (newAddress: string, newPublicKey?: string) => void;
  setNetwork: (network: WalletNetwork, walletPassphrase?: string) => void;
  setKycStatus: (kycStatus: "none" | "pending" | "verified" | "rejected") => void;
};

type WalletStore = WalletStoreState & WalletStoreActions;

export const useWalletStore = create<WalletStore>()(
  persist(
    (set, get) => ({
      status: "disconnected",
      address: null,
      publicKey: null,
      isConnected: false,
      provider: null,
      network: getConfiguredNetwork(),
      balance: null,
      isVerified: false,
      verifiedAt: null,
      lastActivityAt: null,
      addressBook: [],
      addressBookGroups: [],
      walletPassphrase: null,
      diagnosticsImport: null,
      kitSessionActive: false,
      kycStatus: "none",
      isWatchMode: false,

      connect: (provider, address, publicKey, walletPassphrase) =>
        set({
          status: "connected",
          provider,
          address,
          publicKey,
          balance: EMPTY_BALANCE,
          isConnected: true,
          walletPassphrase: walletPassphrase || null,
          lastActivityAt: Date.now(),
          // Kit session is presumed active on fresh connect; caller may
          // override immediately if this is a silent re-establishment.
          kitSessionActive: true,
        }),

      disconnect: () =>
        set({
          status: "disconnected",
          address: null,
          publicKey: null,
          isConnected: false,
          provider: null,
          balance: null,
          isVerified: false,
          verifiedAt: null,
          lastActivityAt: null,
          walletPassphrase: null,
          kitSessionActive: false,
          isWatchMode: false,
        }),

      switchAccount: (newAddress, newPublicKey) =>
        set((state) => ({
          address: newAddress,
          publicKey: newPublicKey || newAddress,
          balance: EMPTY_BALANCE,
          isVerified: false,
          verifiedAt: null,
          lastActivityAt: Date.now(),
          kitSessionActive: true,
        })),

      enterWatchMode: (address) =>
        set({
          status: "connected",
          address,
          publicKey: null,
          isConnected: true,
          provider: null,
          balance: EMPTY_BALANCE,
          walletPassphrase: null,
          lastActivityAt: Date.now(),
          kitSessionActive: false,
          isWatchMode: true,
          isVerified: false,
          verifiedAt: null,
        }),

      exitWatchMode: () =>
        set({
          status: "disconnected",
          address: null,
          publicKey: null,
          isConnected: false,
          provider: null,
          balance: null,
          isVerified: false,
          verifiedAt: null,
          lastActivityAt: null,
          walletPassphrase: null,
          kitSessionActive: false,
          isWatchMode: false,
        }),

      setBalance: (balance) =>
        set((state) => (state.status === "connected" ? { balance } : {})),

      setVerified: (isVerified, verifiedAt) =>
        set({ isVerified, verifiedAt: verifiedAt || Date.now() }),

      clearVerification: () =>
        set({ isVerified: false, verifiedAt: null }),

      isVerificationExpired: () => {
        const state = get();
        if (!state.isVerified || !state.verifiedAt) return true;
        const EXPIRY_TIME = 60 * 60 * 1000; // 1 hour
        return Date.now() - state.verifiedAt > EXPIRY_TIME;
      },

      isWrongNetwork: () => {
        const state = get();
        const expectedNetwork = getConfiguredNetwork();
        return state.isConnected && state.network !== expectedNetwork;
      },

      hasPassphraseMismatch: () => {
        const state = get();
        if (!state.isConnected || !state.walletPassphrase) return false;
        return state.walletPassphrase !== env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE;
      },

      updateActivity: () =>
        set({ lastActivityAt: Date.now() }),

      isSessionExpired: () => {
        const state = get();
        if (!state.isConnected || !state.lastActivityAt) return false;
        return Date.now() - state.lastActivityAt > SESSION_EXPIRY_MS;
      },

      setKitSessionActive: (active) =>
        set({ kitSessionActive: active }),

      addAddressBookEntry: (address, label = "", signedLabel) => {
        if (!address || typeof address !== "string") return;
        const trimmed = address.trim();
        if (!trimmed || !isValidStellarAddress(trimmed)) return;
        const existing = get().addressBook.find(
          (e) => e.address.toLowerCase() === trimmed.toLowerCase()
        );
        if (existing) return; // silently skip duplicates
        // Fail closed: never persist a forged or legacy-unverifiable attestation.
        const cleanSignedLabel = signedLabel && verifySignedLabel(signedLabel) ? signedLabel : undefined;
        set((s) => ({
          addressBook: [
            ...s.addressBook,
            { id: crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2, 8), address: trimmed, label: label.trim(), signedLabel: cleanSignedLabel },
          ],
        }));
      },

      updateAddressBookEntry: (id, updates) => {
        if (updates.address !== undefined) {
          const trimmed = updates.address.trim();
          if (!trimmed || !isValidStellarAddress(trimmed)) return;
          const duplicate = get().addressBook.find(
            (e) => e.id !== id && e.address.toLowerCase() === trimmed.toLowerCase()
          );
          if (duplicate) return;
          updates = { ...updates, address: trimmed };
        }
        // Fail closed on label-attestation updates as well.
        if (updates.signedLabel !== undefined && updates.signedLabel !== null) {
          if (!verifySignedLabel(updates.signedLabel)) {
            updates = { ...updates, signedLabel: undefined };
          }
        }
        set((s) => ({
          addressBook: s.addressBook.map((e) => (e.id === id ? { ...e, ...updates, label: updates.label?.trim() ?? e.label } : e)),
        }));
      },

      removeAddressBookEntry: (id) =>
        set((s) => ({ addressBook: s.addressBook.filter((e) => e.id !== id) })),

      setDiagnosticsImport: (payload) => set({ diagnosticsImport: payload }),

      toggleAddressBookFavorite: (id) =>
        set((s) => ({
          addressBook: s.addressBook.map((e) =>
            e.id === id ? { ...e, isFavorite: !e.isFavorite } : e
          ),
        })),

      addAddressBookGroup: (name) => {
        if (!name || typeof name !== "string") return;
        const trimmed = name.trim();
        if (!trimmed) return;
        const existing = get().addressBookGroups.find(
          (g) => g.name.toLowerCase() === trimmed.toLowerCase()
        );
        if (existing) return;
        set((s) => ({
          addressBookGroups: [
            ...s.addressBookGroups,
            { id: crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2, 8), name: trimmed, favorite: false },
          ],
        }));
      },

      updateAddressBookGroup: (id, updates) =>
        set((s) => ({
          addressBookGroups: s.addressBookGroups.map((g) =>
            g.id === id ? { ...g, ...updates, name: updates.name?.trim() ?? g.name } : g
          ),
        })),

      removeAddressBookGroup: (id) =>
        set((s) => ({
          addressBookGroups: s.addressBookGroups.filter((g) => g.id !== id),
          addressBook: s.addressBook.map((e) => ({
            ...e,
            groupIds: e.groupIds.filter((gid) => gid !== id),
          })),
        })),
        
      setNetwork: (network, walletPassphrase) =>
        set((s) => ({
          network,
          walletPassphrase: walletPassphrase ?? s.walletPassphrase,
        })),
      setKycStatus: (kycStatus) => set({ kycStatus }),
    }),
    {
      name: "kora-wallet",
      version: WALLET_STORE_VERSION,
      storage: createPersistentJSONStorage(),
      partialize: (s) => ({
        address: s.address,
        publicKey: s.publicKey,
        provider: s.provider,
        network: s.network,
        isVerified: s.isVerified,
        verifiedAt: s.verifiedAt,
        lastActivityAt: s.lastActivityAt,
        addressBook: s.addressBook,
        addressBookGroups: s.addressBookGroups,
        walletPassphrase: s.walletPassphrase,
        diagnosticsImport: s.diagnosticsImport,
        kycStatus: s.kycStatus,
      }),
      migrate: (persisted, version) => migrateWalletPersistedState(persisted, version) as WalletStore,
      // Invalidate insecure legacy attestations on load: anything that fails
      // real Ed25519 verification loses its trusted badge explicitly.
      onRehydrateStorage: () => (state) => {
        if (state?.addressBook) {
          state.addressBook = pruneInvalidSignedLabels(state.addressBook);
        }
      },
    }
  )
);

// ── Granular selector hooks ───────────────────────────────────────────────────
// Use these instead of subscribing to the full store. Each hook re-renders
// its consumer only when its specific slice changes, preventing unrelated
// store updates (e.g. balance polling) from cascading to the full Navbar.

export const useWalletIsConnected = () =>
  useWalletStore((s: WalletStore) => s.isConnected);

export const useWalletAddress = () =>
  useWalletStore((s: WalletStore) => s.address);

export const useWalletBalance = () =>
  useWalletStore((s: WalletStore) => s.balance);

export const useWalletNetwork = () =>
  useWalletStore((s: WalletStore) => s.network);

export const useWalletKycStatus = () =>
  useWalletStore((s: WalletStore) => s.kycStatus);
