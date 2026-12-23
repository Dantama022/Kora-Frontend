import { fireEvent, render, screen } from "@testing-library/react";
import { Keypair } from "@stellar/stellar-sdk";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PreferencesTransfer } from "@/components/settings/PreferencesTransfer";
import { MAX_IMPORT_ENTRIES, MAX_LABEL_LENGTH } from "@/lib/addressBookImport";
import { decryptPreferences, PreferencesCryptoError } from "@/lib/preferencesCrypto";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import es from "@/messages/es.json";
import ptBR from "@/messages/pt-BR.json";
import { useWalletStore } from "@/store";
import { useSettingsStore } from "@/store/settingsStore";

// The decrypted payload is what is under test; the crypto is not.
vi.mock("@/lib/preferencesCrypto", () => ({
  decryptPreferences: vi.fn(),
  encryptPreferences: vi.fn(),
  isPreferencesCryptoError: (error: unknown) =>
    error instanceof Error && typeof (error as { code?: unknown }).code === "string",
  PreferencesCryptoError: class PreferencesCryptoError extends Error {
    constructor(
      public readonly code: string,
      message: string
    ) {
      super(message);
      this.name = "PreferencesCryptoError";
    }
  },
}));

const LOCALES = { en, es, ar, "pt-BR": ptBR };
const address = () => Keypair.random().publicKey();
const book = () =>
  useWalletStore.getState().addressBook.map(({ address, label }) => ({ address, label }));
const thresholds = () => useSettingsStore.getState().concentration.thresholds;

const settings = {
  concentration: { thresholds: { debtor: 41, jurisdiction: 42, riskTier: 43 } },
};

async function importPayload(payload: unknown, locale: keyof typeof LOCALES = "en") {
  if (payload instanceof Error) vi.mocked(decryptPreferences).mockRejectedValue(payload);
  else vi.mocked(decryptPreferences).mockResolvedValue(payload);

  const { container, unmount } = render(
    <NextIntlClientProvider locale={locale} messages={LOCALES[locale]}>
      <PreferencesTransfer />
    </NextIntlClientProvider>
  );
  fireEvent.change(container.querySelector('input[type="password"]')!, {
    target: { value: "correct horse" },
  });
  const file = new File(["{}"], "prefs.json");
  file.text = async () => "{}";
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [file] },
  });
  const status = await screen.findByRole(payload instanceof Error ? "alert" : "status");
  const message = status.textContent ?? "";
  unmount();
  return message;
}

describe("PreferencesTransfer import", () => {
  beforeEach(() => {
    useWalletStore.setState({ addressBook: [] });
    useSettingsStore
      .getState()
      .setConcentrationThresholds({ debtor: 30, jurisdiction: 30, riskTier: 30 });
  });

  it("imports settings and valid entries", async () => {
    const entries = [
      { address: address(), label: "Treasury" },
      { address: address(), label: "" },
    ];
    expect(await importPayload({ settings, addressBook: entries })).toBe("Preferences imported.");
    expect(book()).toEqual(entries);
    expect(thresholds()).toEqual(settings.concentration.thresholds);
  });

  it("skips invalid entries and reports how many", async () => {
    const good = { address: address(), label: "x".repeat(MAX_LABEL_LENGTH) };
    const message = await importPayload({
      settings,
      addressBook: [
        good,
        { address: "not-an-address", label: "bad address" },
        { address: `C${good.address.slice(1)}`, label: "contract" },
        { address: address(), label: "x".repeat(MAX_LABEL_LENGTH + 1) },
        { address: address(), label: { evil: true } },
        { label: "no address" },
        null,
      ],
    });
    expect(book()).toEqual([good]);
    expect(message).toBe(
      "Preferences imported. Address book: 1 entry added, 6 skipped (invalid, duplicate, or over the limit of 500)."
    );
  });

  it("caps the number of entries", async () => {
    // Real key generation is slow; padding past the cap never gets validated.
    const entries = [
      { address: address(), label: "first" },
      ...Array.from({ length: MAX_IMPORT_ENTRIES - 1 }, () => ({ address: "bad" })),
      { address: address(), label: "over the cap" },
    ];
    const message = await importPayload({ addressBook: entries });
    expect(book()).toEqual([entries[0]]);
    expect(message).toContain("1 entry added, 500 skipped");
  });

  it("does not add duplicates, in one file or across imports", async () => {
    const entry = { address: address(), label: "Mine" };
    const other = { address: address(), label: "Other" };
    const payload = { addressBook: [entry, { ...entry, label: "Copy" }, other] };

    expect(await importPayload(payload)).toContain("2 entries added, 1 skipped");
    expect(await importPayload(payload)).toContain("0 entries added, 3 skipped");
    expect(book()).toEqual([entry, other]);
  });

  it.each([
    ["not a list", { address: "x" }],
    ["null", null],
    ["too large", [{ address: "x", label: "x".repeat(1_000_001) }]],
  ])("still imports settings when the address book is %s", async (_name, addressBook) => {
    expect(await importPayload({ settings, addressBook })).toBe(
      en.settings.transfer.importedWithoutAddressBook
    );
    expect(thresholds()).toEqual(settings.concentration.thresholds);
    expect(book()).toEqual([]);
  });

  it("imports a file that has no address book", async () => {
    expect(await importPayload({ settings })).toBe("Preferences imported.");
  });

  it("changes nothing when the file cannot be decrypted", async () => {
    expect(
      await importPayload(new PreferencesCryptoError("invalid-format", "Invalid backup"))
    ).toBe(en.settings.transfer.invalidFormat);
    expect(thresholds().debtor).toBe(30);
    expect(book()).toEqual([]);
  });

  it("reports wrong-passphrase distinctly", async () => {
    expect(
      await importPayload(new PreferencesCryptoError("wrong-passphrase", "Wrong passphrase"))
    ).toBe(en.settings.transfer.wrongPassphrase);
  });

  it("reports corrupt backups distinctly", async () => {
    expect(await importPayload(new PreferencesCryptoError("corrupt", "Tampered backup"))).toBe(
      en.settings.transfer.corrupt
    );
  });

  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
    "reports the skipped count in %s",
    async (locale) => {
      const message = await importPayload(
        { addressBook: [{ address: address() }, ...Array(7).fill({ address: "bad" })] },
        locale
      );
      expect(message).toMatch(/7|٧/);
      expect(message).toMatch(/500|٥٠٠/);
      expect(message).not.toMatch(/[{}]|settings\.transfer/);
    }
  );
});
