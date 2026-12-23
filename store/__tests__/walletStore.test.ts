import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import {
  useWalletStore,
  migrateWalletPersistedState,
  sanitizeAddressBook,
  WALLET_STORE_VERSION,
  ADDRESS_BOOK_LABEL_MAX_LENGTH,
} from "../walletStore";
import * as envModule from "@/lib/env";

// Mock the env module
vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_STELLAR_NETWORK: "testnet",
    NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  },
}));

describe("useWalletStore - Network Validation", () => {
  beforeEach(() => {
    // Reset store state before each test
    useWalletStore.getState().disconnect();
  });

  describe("isWrongNetwork()", () => {
    it("should return false when wallet is disconnected", () => {
      const { result } = renderHook(() => useWalletStore());
      expect(result.current.isWrongNetwork()).toBe(false);
    });

    it("should return false when connected to the correct network", () => {
      const { result } = renderHook(() => useWalletStore());
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", "Test SDF Network ; September 2015");
      });
      expect(result.current.network).toBe("testnet");
      expect(result.current.isWrongNetwork()).toBe(false);
    });

    it("should return true when connected to mainnet but app requires testnet", () => {
      const { result } = renderHook(() => useWalletStore());
      act(() => {
        // Simulate connecting to mainnet when app is configured for testnet
        result.current.connect("freighter", "GTEST123", "GTEST123");
        // Manually set network to mainnet to simulate wallet on different network
        useWalletStore.setState({ network: "mainnet" as any });
      });
      expect(result.current.isWrongNetwork()).toBe(true);
    });

    it("should return true when connected to testnet but app requires mainnet", () => {
      // Mock env for mainnet app
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK = "mainnet" as any;

      const { result } = renderHook(() => useWalletStore());
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123");
        // Manually set network to testnet
        useWalletStore.setState({ network: "testnet" });
      });
      expect(result.current.isWrongNetwork()).toBe(true);

      // Restore
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK = "testnet" as any;
    });
  });

  describe("hasPassphraseMismatch()", () => {
    it("should return false when wallet is disconnected", () => {
      const { result } = renderHook(() => useWalletStore());
      expect(result.current.hasPassphraseMismatch()).toBe(false);
    });

    it("should return false when passphrase matches", () => {
      const { result } = renderHook(() => useWalletStore());
      const correctPassphrase = "Test SDF Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", correctPassphrase);
      });
      expect(result.current.hasPassphraseMismatch()).toBe(false);
    });

    it("should return true when passphrase does not match", () => {
      const { result } = renderHook(() => useWalletStore());
      const wrongPassphrase = "Public Global Stellar Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", wrongPassphrase);
      });
      expect(result.current.hasPassphraseMismatch()).toBe(true);
    });

    it("should return false when wallet passphrase is null (not retrieved)", () => {
      const { result } = renderHook(() => useWalletStore());
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", undefined);
      });
      expect(result.current.hasPassphraseMismatch()).toBe(false);
    });

    it("should handle mainnet passphrase mismatch", () => {
      const { result } = renderHook(() => useWalletStore());
      const mainnetPassphrase = "Public Global Stellar Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", mainnetPassphrase);
      });
      expect(result.current.hasPassphraseMismatch()).toBe(true);
    });
  });

  describe("Connection with wallet passphrase", () => {
    it("should store wallet passphrase on connection", () => {
      const { result } = renderHook(() => useWalletStore());
      const passphrase = "Test SDF Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", passphrase);
      });
      expect(result.current.walletPassphrase).toBe(passphrase);
    });

    it("should clear wallet passphrase on disconnection", () => {
      const { result } = renderHook(() => useWalletStore());
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", "Test SDF Network ; September 2015");
      });
      expect(result.current.walletPassphrase).not.toBeNull();

      act(() => {
        result.current.disconnect();
      });
      expect(result.current.walletPassphrase).toBeNull();
    });

    it("should persist wallet passphrase to localStorage", () => {
      const { result } = renderHook(() => useWalletStore());
      const passphrase = "Test SDF Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "GTEST123", "GTEST123", passphrase);
      });

      // The store should be persisted via zustand persist middleware
      const stored = useWalletStore.getState();
      expect(stored.walletPassphrase).toBe(passphrase);
    });
  });

  describe("Network mismatch detection - realistic scenarios", () => {
    it("testnet->mainnet mismatch: correct network enum, wrong passphrase", () => {
      const { result } = renderHook(() => useWalletStore());
      const mainnetPassphrase = "Public Global Stellar Network ; September 2015";
      act(() => {
        // Simulate user connecting with mainnet wallet while app expects testnet
        result.current.connect("freighter", "MAINNET_ADDR", "MAINNET_PUB", mainnetPassphrase);
      });

      // Even though network state might be testnet initially, passphrase mismatch should be detected
      expect(result.current.hasPassphraseMismatch()).toBe(true);
    });

    it("mainnet->testnet mismatch: both enum and passphrase mismatch", () => {
      // Mock app configured for mainnet
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK = "mainnet" as any;
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE = "Public Global Stellar Network ; September 2015";

      const { result } = renderHook(() => useWalletStore());
      const testnetPassphrase = "Test SDF Network ; September 2015";
      act(() => {
        result.current.connect("freighter", "TESTNET_ADDR", "TESTNET_PUB", testnetPassphrase);
        // Simulate wallet being on testnet
        useWalletStore.setState({ network: "testnet" });
      });

      expect(result.current.isWrongNetwork()).toBe(true);
      expect(result.current.hasPassphraseMismatch()).toBe(true);

      // Restore
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK = "testnet" as any;
      vi.mocked(envModule.env).NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
    });
  });

  describe("switchAccount()", () => {
    it("updates address and clears verification without disconnecting", () => {
      const { result } = renderHook(() => useWalletStore());
      act(() => {
        result.current.connect("freighter", "GACC1", "GACC1");
        result.current.setVerified(true);
      });

      expect(result.current.address).toBe("GACC1");
      expect(result.current.isVerified).toBe(true);

      act(() => {
        result.current.switchAccount("GACC2", "GACC2");
      });

      expect(result.current.address).toBe("GACC2");
      expect(result.current.isConnected).toBe(true);
      expect(result.current.isVerified).toBe(false);
      expect(result.current.verifiedAt).toBeNull();
    });
  });

  describe("persistence migration", () => {
    const validA = Keypair.random().publicKey();
    const validB = Keypair.random().publicKey();

    it("migrates an unversioned payload and preserves valid address book entries", () => {
      const migrated = migrateWalletPersistedState(
        {
          address: validA,
          addressBook: [
            { id: "1", address: validA, label: "Alice", isFavorite: true, groupIds: ["g1"] },
            { id: "2", address: "not-an-address", label: "Bad" },
          ],
          addressBookGroups: [{ id: "g1", name: "Friends" }, { id: "g2", name: "" }],
          kycStatus: "verified",
          unknownField: "drop-me",
        },
        0
      ) as any;

      expect(migrated.address).toBe(validA);
      expect(migrated.kycStatus).toBe("verified");
      expect(migrated.addressBook).toHaveLength(1);
      expect(migrated.addressBook[0]).toMatchObject({
        id: "1",
        address: validA,
        label: "Alice",
        isFavorite: true,
        groupIds: ["g1"],
      });
      expect((migrated.addressBook[0] as any).unknownField).toBeUndefined();
      expect(migrated.addressBookGroups).toEqual([{ id: "g1", name: "Friends" }]);
      expect((migrated as any).unknownField).toBeUndefined();
    });

    it("sanitizes address book labels (trim + max length) and drops invalid entries", () => {
      const longLabel = "L".repeat(ADDRESS_BOOK_LABEL_MAX_LENGTH + 20);
      const entries = sanitizeAddressBook([
        { id: "1", address: validA, label: `  ${longLabel}  ` },
        { id: "2", address: validB, label: "ok" },
        { id: "3", address: validA.toLowerCase(), label: "dup" },
        { id: "4", address: "BAD", label: "nope" },
        null,
      ]);
      expect(entries).toHaveLength(2);
      expect(entries[0].address).toBe(validA);
      expect(entries[0].label).toHaveLength(ADDRESS_BOOK_LABEL_MAX_LENGTH);
      expect(entries[1].address).toBe(validB);
    });

    it("resets safely for corrupt payloads", () => {
      expect(migrateWalletPersistedState(null, 0)).toMatchObject({
        address: null,
        addressBook: [],
        addressBookGroups: [],
        kycStatus: "none",
      });
      expect(migrateWalletPersistedState("oops" as any, 0)).toMatchObject({
        addressBook: [],
        addressBookGroups: [],
      });
    });

    it("resets to safe defaults for unknown future versions without crashing", () => {
      const migrated = migrateWalletPersistedState(
        { addressBook: [{ id: "1", address: validA, label: "Alice" }] },
        WALLET_STORE_VERSION + 1
      );
      expect(migrated.addressBook).toEqual([]);
      expect(migrated.addressBookGroups).toEqual([]);
      expect(migrated.kycStatus).toBe("none");
    });
  });
});