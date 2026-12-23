"use client";

/**
 * Encrypted export/import of local preferences (#1241).
 *
 * Settings and the address book (which holds addresses and private labels) are
 * bundled and encrypted with a user passphrase before leaving the browser.
 */

import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSettingsStore, sanitizeSettings } from "@/store/settingsStore";
import { useWalletStore } from "@/store";
import { importAddressBook, MAX_IMPORT_ENTRIES } from "@/lib/addressBookImport";
import {
  decryptPreferences,
  encryptPreferences,
  isPreferencesCryptoError,
} from "@/lib/preferencesCrypto";

const MIN_PASSPHRASE_LENGTH = 8;

type Status = { kind: "success" | "warning" | "error"; message: string } | null;

const STATUS_CLASSES = {
  success: "text-sm text-emerald-400",
  warning: "text-sm text-amber-400",
  error: "text-sm text-red-400",
};

/**
 * Add the valid entries of a decrypted address book to the wallet store.
 * Returns how many were added and skipped, or null when the whole book was
 * unusable (not a list, or too large).
 */
function importEntries(addressBook: unknown): { added: number; skipped: number } | null {
  const store = useWalletStore.getState();
  const { imported, rejected, warnings } = importAddressBook(JSON.stringify({ addressBook }), {
    existingAddresses: store.addressBook.map((entry) => entry.address),
  });
  if (imported.length === 0 && rejected.length === 0 && warnings.length > 0) return null;
  for (const { address, label } of imported) store.addAddressBookEntry(address, label);
  return { added: imported.length, skipped: rejected.length };
}

export function PreferencesTransfer() {
  const t = useTranslations("settings.transfer");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const passphraseValid = passphrase.length >= MIN_PASSPHRASE_LENGTH;

  const handleExport = async () => {
    if (!passphraseValid) return;
    setBusy(true);
    setStatus(null);
    try {
      const { notifications, tour, concentration } = useSettingsStore.getState();
      const addressBook = useWalletStore
        .getState()
        .addressBook.map(({ address, label }) => ({ address, label }));
      const encrypted = await encryptPreferences(
        { settings: { notifications, tour, concentration }, addressBook },
        passphrase
      );
      const blob = new Blob([JSON.stringify(encrypted)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kora-preferences-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setStatus({ kind: "success", message: t("exported") });
    } catch {
      setStatus({ kind: "error", message: t("exportFailed") });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (file: File) => {
    setBusy(true);
    setStatus(null);
    try {
      const data = (await decryptPreferences(await file.text(), passphrase)) as {
        settings?: unknown;
        addressBook?: unknown;
      };
      const { notifications, tour, concentration } = sanitizeSettings(data?.settings);
      const store = useSettingsStore.getState();
      store.setNotifications(notifications);
      store.setTourSettings(tour);
      store.setConcentrationThresholds(concentration.thresholds);

      // Settings are already applied: a bad address book must not undo them.
      const book =
        data?.addressBook === undefined
          ? { added: 0, skipped: 0 }
          : importEntries(data.addressBook);
      if (!book) {
        setStatus({ kind: "warning", message: t("importedWithoutAddressBook") });
      } else if (book.skipped > 0) {
        setStatus({
          kind: "warning",
          message: t("importedWithSkipped", { ...book, max: MAX_IMPORT_ENTRIES }),
        });
      } else {
        setStatus({ kind: "success", message: t("imported") });
      }
    } catch (error) {
      if (isPreferencesCryptoError(error)) {
        const messageKey =
          error.code === "invalid-format"
            ? "invalidFormat"
            : error.code === "wrong-passphrase"
              ? "wrongPassphrase"
              : "corrupt";
        setStatus({ kind: "error", message: t(messageKey) });
      } else {
        setStatus({ kind: "error", message: t("importFailed") });
      }
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <section aria-labelledby="preferences-transfer-title" className="space-y-4">
      <div>
        <h2 id="preferences-transfer-title" className="text-lg font-semibold text-foreground">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      </div>

      <Input
        label={t("passphrase")}
        type="password"
        autoComplete="new-password"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        hint={t("passphraseHint", { min: MIN_PASSPHRASE_LENGTH })}
      />

      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={handleExport} disabled={!passphraseValid || busy}>
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("export")}
        </Button>
        <Button
          variant="outline"
          onClick={() => fileRef.current?.click()}
          disabled={!passphraseValid || busy}
        >
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          {t("import")}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label={t("import")}
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleImport(file);
          }}
        />
      </div>

      {status && (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={STATUS_CLASSES[status.kind]}
        >
          {status.message}
        </p>
      )}
    </section>
  );
}
