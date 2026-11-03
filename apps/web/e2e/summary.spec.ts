import { expect, test } from "@playwright/test";
import { seedAppointmentRequest } from "./db";

test("the weekly summary shows the week in one sentence and the one job for this week", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  // A brand-new business: nobody wrote yet, so the job is to share the page
  await page.goto("/tr/summary");
  await expect(page.getByText("İlk özetin pazartesi sabahı telefonuna gelecek.")).toBeVisible();
  await expect(page.getByTestId("summary-headline")).toContainText("Geçen hafta kimse yazmadı.");
  // No device has notifications on yet: the button says so instead of pretending it sent
  await page.getByRole("button", { name: /Telefonuma şimdi gönder/ }).click();
  await expect(page.getByText("Önce Randevular ekranından")).toBeVisible();

  const action = page.getByTestId("summary-action");
  await expect(action).toContainText("Sayfanı Instagram profiline ve Google kaydına ekle");
  await action.getByRole("link", { name: "Sayfa linkini al" }).click();
  await expect(page).toHaveURL(/\/tr\/settings\/channel$/);

  // An appointment request waiting outranks everything else
  await seedAppointmentRequest(email, { name: "Saç kesimi", priceMinor: 35000 });
  await page.goto("/tr/summary");
  await expect(page.getByTestId("summary-action")).toContainText("1 randevu talebi onayını bekliyor.");
  await page.getByTestId("summary-action").getByRole("link", { name: "Talepleri gör" }).click();
  await expect(page).toHaveURL(/\/tr\/appointments$/);

  // Always reachable from the results screen
  await page.goto("/tr/results");
  await page.getByRole("link", { name: /Haftalık özet/ }).click();
  await expect(page).toHaveURL(/\/tr\/summary$/);
});
