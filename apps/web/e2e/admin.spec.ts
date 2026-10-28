import { expect, test } from "@playwright/test";
import { makeFounder } from "./db";

test("the founder finds a target customer and opens a visit card", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Kurucu Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/create-org$/);
  await makeFounder(email);

  await page.goto("/tr/admin");
  await expect(page.getByText("Bu haftanın tek önerisi")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kurulum hunisi" })).toBeVisible();
  await page.getByRole("link", { name: "Bu sektörde hedef müşteri bul" }).click();

  await expect(page).toHaveURL(/\/tr\/admin\/prospects\?template=/);
  await page.getByLabel("Bölge").fill("Kadıköy, İstanbul");
  await page.getByRole("button", { name: "Ara", exact: true }).click();
  // Without GOOGLE_MAPS_API_KEY the page explains what is missing instead of failing
  await expect(
    page.getByText(/GOOGLE_MAPS_API_KEY|Bu aramada işletme bulunamadı|Takibe al/).first(),
  ).toBeVisible();

  const name = `Test Kuaför ${Date.now()}`;
  await page.getByLabel("İşletme adı").fill(name);
  await page.getByLabel("İlçe").fill("Kadıköy");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();

  const row = page.getByTestId("prospect").filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole("combobox").selectOption("trial");
  await expect(row.getByRole("combobox")).toHaveValue("trial");

  // Deleting asks for confirmation first
  page.once("dialog", (dialog) => void dialog.accept());
  const other = `Silinecek ${Date.now()}`;
  await page.getByLabel("İşletme adı").fill(other);
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  const otherRow = page.getByTestId("prospect").filter({ hasText: other });
  await otherRow.getByRole("button", { name: "Sil" }).click();
  await expect(otherRow).toHaveCount(0);

  await row.getByRole("link", { name: "Kartı aç" }).click();
  await expect(page).toHaveURL(/\/tr\/admin\/visit-card\//);
  await expect(page.getByText(`${name} için`)).toBeVisible();
  await expect(page.getByText("Ana teklif")).toBeVisible();
  await expect(page.getByText("Gizli müşteri testi")).toBeVisible();
});
