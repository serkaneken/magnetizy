import { expect, test } from "@playwright/test";
import { seedAppointmentRequest } from "./db";

test("an appointment the assistant caught is confirmed with one click and counted as money", async ({
  page,
}) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await seedAppointmentRequest(email, { name: "Saç kesimi + Fön", priceMinor: 45000 });

  // The request outranks everything else on the dashboard
  await page.reload();
  await expect(page.getByTestId("next-appointments")).toContainText("1 randevu talebi onayını bekliyor");
  await page.getByRole("link", { name: "Talepleri gör" }).click();
  await expect(page).toHaveURL(/\/tr\/appointments$/);

  const request = page.getByTestId("appointment-pending");
  await expect(request).toContainText("Saç kesimi + Fön");
  await expect(request).toContainText("450 TL");
  await expect(request).toContainText("Mesai dışında yakalandı");
  await request.getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Müşteriye haber verildi.")).toBeVisible();

  // The customer sees the confirmation in their chat
  await page.getByRole("link", { name: "Gelen kutusu" }).click();
  await page.getByTestId("inbox-item").first().click();
  await expect(page.getByText(/Randevunuz onaylandı: Saç kesimi \+ Fön/)).toBeVisible();

  // Results show real money, from the price list
  await page.goto("/tr/results");
  await expect(page.getByTestId("results-sales")).toContainText("Onaylanan 1 randevu: 450 TL");
});
