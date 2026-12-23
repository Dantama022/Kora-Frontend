import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { installMockWallet, connectMockWallet, MOCK_ADDRESS } from "./helpers/mock-wallet";

test.describe("settings page", () => {
  test.beforeEach(async ({ page }) => {
    await installMockWallet(page);
  });

  test("shows the wallet-required empty state while disconnected", async ({ page }) => {
    await page.goto("/settings");

    // Preferences are per-wallet, so the disconnected surface is a connect gate
    // rather than the notification toggles.
    await expect(page.getByRole("button", { name: /connect/i })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("connect CTA opens the wallet modal", async ({ page }) => {
    await page.goto("/settings");

    await page.getByRole("button", { name: /connect/i }).click();

    // The CTA routes through the shared wallet modal, not a bespoke flow.
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test("renders notification settings once connected", async ({ page }) => {
    await connectMockWallet(page);
    await page.goto("/settings");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("switch").first()).toBeVisible();
  });

  test("persists notification preferences across a reload", async ({ page }) => {
    await connectMockWallet(page);
    await page.goto("/settings");

    const toggle = page.getByRole("switch").first();
    await expect(toggle).toBeVisible();

    const initial = await toggle.getAttribute("aria-checked");
    await toggle.click();
    const toggled = await toggle.getAttribute("aria-checked");
    expect(toggled).not.toBe(initial);

    await page.reload();

    // settingsStore persists per wallet, so the flipped value must survive.
    await expect(page.getByRole("switch").first()).toHaveAttribute(
      "aria-checked",
      toggled as string
    );
  });

  test("scopes persistence to the connected wallet's bucket", async ({ page }) => {
    await connectMockWallet(page);
    await page.goto("/settings");

    const toggle = page.getByRole("switch").first();
    await expect(toggle).toBeVisible();
    await toggle.click();

    // The persist key rotates to kora-settings-store-${address} on connect, so
    // the wallet's profile lives in its own bucket...
    const bucket = await page.evaluate(
      (address) => localStorage.getItem(`kora-settings-store-${address}`),
      MOCK_ADDRESS
    );
    expect(bucket).toBeTruthy();
    const walletState = JSON.parse(bucket as string).state;
    expect(walletState.notifications).toBeTruthy();

    // ...and the shared/disconnected bucket never persists the cross-wallet
    // snapshot map, so one profile's preferences cannot linger for the next.
    const shared = await page.evaluate(() => localStorage.getItem("kora-settings-store"));
    if (shared) {
      expect(JSON.parse(shared).state.notificationsByWallet).toBeUndefined();
    }
  });

  test("exports an encrypted preferences backup and restores it", async ({ page }) => {
    await connectMockWallet(page);
    await page.goto("/settings");

    const toggle = page.getByRole("switch").first();
    await expect(toggle).toBeVisible();
    const initial = await toggle.getAttribute("aria-checked");
    await toggle.click();
    const exportedValue = await toggle.getAttribute("aria-checked");

    const passphrase = page.getByLabel("Passphrase");
    await passphrase.fill("correct horse battery");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export encrypted" }).click();
    const download = await downloadPromise;
    const path = await download.path();
    expect(path).toBeTruthy();
    const backupText = await readFile(path!, "utf8");
    const backup = JSON.parse(backupText);
    expect(backup.format).toBe("kora-prefs-v1");
    expect(backupText).not.toContain("notifications");
    expect(backup.data).toBeTruthy();

    await page.evaluate((address) => {
      localStorage.removeItem(`kora-settings-store-${address}`);
    }, MOCK_ADDRESS);
    await page.reload();

    const resetToggle = page.getByRole("switch").first();
    await expect(resetToggle).toBeVisible();
    await expect(resetToggle).not.toHaveAttribute("aria-checked", exportedValue as string);

    await page.getByLabel("Passphrase").fill("incorrect passphrase");
    await page.getByLabel("Import file").setInputFiles({
      name: "kora-preferences.json",
      mimeType: "application/json",
      buffer: Buffer.from(backupText),
    });
    await expect(page.getByRole("alert")).toContainText("The passphrase is incorrect.");

    await page.getByLabel("Passphrase").fill("correct horse battery");
    await page.getByLabel("Import file").setInputFiles({
      name: "kora-preferences.json",
      mimeType: "application/json",
      buffer: Buffer.from(backupText),
    });
    await expect(page.getByRole("status")).toContainText("Preferences imported.");
    await expect(page.getByRole("switch").first()).toHaveAttribute(
      "aria-checked",
      exportedValue as string
    );
    expect(initial).not.toBe(exportedValue);
  });

  test("shows typed import failures and keeps short-passphrase controls disabled", async ({
    page,
  }) => {
    await connectMockWallet(page);
    await page.goto("/settings");

    await expect(page.getByRole("button", { name: "Export encrypted" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Import file" })).toBeDisabled();

    await page.getByLabel("Passphrase").fill("short");
    await expect(page.getByRole("button", { name: "Export encrypted" })).toBeDisabled();

    await page.getByLabel("Passphrase").fill("wrong pass phrase");
    await page.getByLabel("Import file").setInputFiles({
      name: "malformed.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
    await expect(page.getByRole("alert")).toContainText(
      "This is not a valid encrypted preferences backup."
    );
  });
});
