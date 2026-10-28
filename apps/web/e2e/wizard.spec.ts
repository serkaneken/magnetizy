import { expect, test, type Page } from "@playwright/test";

async function signUpWithOrganization(page: Page): Promise<void> {
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(`e2e+${Date.now()}@example.com`);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/create-org$/);
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
}

test("choose a sector, enter business details and get the next step", async ({ page }) => {
  await signUpWithOrganization(page);

  await page.getByRole("link", { name: "Sektörümü seç" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/sector$/);
  await expect(page.getByText("Adım 1/5")).toBeVisible();
  await page.getByRole("button", { name: /Kuaför \/ berber/ }).click();

  await expect(page).toHaveURL(/\/tr\/onboarding\/details$/);
  await page.getByLabel("Açık adres").fill("Bağdat Cad. No: 10, Kadıköy");
  await page.getByLabel("Şehir").fill("İstanbul");
  await page.getByLabel("Telefon").fill("+90 532 000 00 00");
  await page.getByLabel("Hizmet", { exact: true }).fill("Saç kesimi");
  await page.getByLabel("Fiyat (TL)").fill("çok pahalı");
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();

  // Server-side validation points at the wrong row and keeps what was typed
  await expect(page.getByText("1. satırı kontrol edin")).toBeVisible();
  await expect(page.getByLabel("Açık adres")).toHaveValue("Bağdat Cad. No: 10, Kadıköy");

  await page.getByLabel("Fiyat (TL)").fill("1.250,50");
  await page.getByRole("button", { name: "+ Hizmet ekle" }).click();
  await page.getByLabel("Hizmet", { exact: true }).nth(1).fill("Fön");
  await page.getByRole("radio", { name: "Profesyonel" }).check();
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();

  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByText("Bilgi bankasını doldur")).toBeVisible();
  await expect(page.getByText("Yakında")).toBeVisible();

  // Saved values come back when the step is revisited
  await page.goto("/tr/onboarding/details");
  await expect(page.getByLabel("Fiyat (TL)").first()).toHaveValue("1250,50");
  await expect(page.getByLabel("Hizmet", { exact: true }).nth(1)).toHaveValue("Fön");
  await expect(page.getByRole("radio", { name: "Profesyonel" })).toBeChecked();

  await page.goto("/tr/onboarding/sector");
  await expect(page.getByRole("button", { name: /Kuaför \/ berber/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("later steps cannot be opened before the sector is chosen", async ({ page }) => {
  await signUpWithOrganization(page);
  await page.goto("/tr/onboarding/details");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
});
