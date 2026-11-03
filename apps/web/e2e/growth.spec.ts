import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { seedKnowledgeGap, setGooglePlaceId } from "./db";

test("a counter poster sends happy customers straight to the Google review form", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await page.goto("/tr/onboarding/sector");
  await page.getByRole("button", { name: /Kuaför \/ berber/ }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/details$/);

  // Without a Google listing the poster explains what to do first
  await page.goto("/tr/poster");
  await expect(page.getByText("Önce Ayarlar > Google kaydı'ndan işletmeni seç")).toBeVisible();

  await setGooglePlaceId(email, "ChIJe2e-test-place");
  await page.goto("/tr/settings/google");
  const tools = page.getByTestId("review-tools");
  await expect(tools).toBeVisible();
  await tools.getByRole("link", { name: "Yorum posterini aç" }).click();
  await expect(page).toHaveURL(/\/tr\/poster$/);
  const poster = page.getByTestId("review-poster");
  await expect(poster).toContainText("Yıldız Kuaför");
  await expect(poster).toContainText("Bizi beğendiniz mi?");
  await expect(poster.getByTestId("review-qr").locator("svg")).toBeVisible();
  // No chat QR before the business has a chat: the QR, plus the small brand mark at the bottom
  await expect(poster.locator("svg")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Yazdır" })).toBeVisible();

  // A business owner cannot open the founder's gift posters
  await page.goto(`/tr/poster/prospect/${randomUUID()}`);
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
});

test("the owner teaches the assistant a question it could not answer", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await seedKnowledgeGap(email, "Otopark var mı?");
  await seedKnowledgeGap(email, "otopark var mı");
  await seedKnowledgeGap(email, "Kartla ödeme alıyor musunuz?");

  await page.goto("/tr/settings/knowledge");
  await expect(page.getByText("Asistanın bilemediği 2 soru")).toBeVisible();
  const parking = page.getByTestId("knowledge-gap").filter({ hasText: "otopark" });
  await expect(parking).toContainText("2 kişi sordu");
  await parking.getByLabel(/Cevap:/).fill("Evet, binanın önünde ücretsiz otopark var.");
  await parking.getByRole("button", { name: "Asistana öğret" }).click();

  // The answer becomes a knowledge source and the question leaves the list
  await expect(page.getByText("Asistanın bilemediği 1 soru")).toBeVisible();
  await expect(page.getByText("otopark var mı").first()).toBeVisible(); // now the source's title

  await page
    .getByTestId("knowledge-gap")
    .filter({ hasText: "Kartla ödeme" })
    .getByRole("button", { name: "Bunu ben cevaplarım" })
    .click();
  await expect(page.getByTestId("knowledge-gap")).toHaveCount(0);
});

test("a business with a booking system gives the assistant its link", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await page.goto("/tr/onboarding/sector");
  await page.getByRole("button", { name: /Kuaför \/ berber/ }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/details$/);
  await page.getByLabel("Açık adres").fill("Bağdat Cad. No: 10, Kadıköy");
  await page.getByLabel("Şehir").fill("İstanbul");
  await page.getByLabel("Telefon").fill("+90 532 000 00 00");
  await page.getByLabel("Hizmet", { exact: true }).fill("Saç kesimi");
  await page.getByLabel("Fiyat (TL)").first().fill("350-600");

  // Not a real public address: explained, nothing saved
  await page.getByLabel("Online randevu linkin (varsa)").fill("http://localhost/randevu");
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();
  await expect(page.getByText("Randevu linki https ile başlayan geçerli bir adres olmalı.")).toBeVisible();

  await page.getByLabel("Online randevu linkin (varsa)").fill("booksy.com/tr-tr/12345");
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await page.goto("/tr/settings/business");
  await expect(page.getByLabel("Online randevu linkin (varsa)")).toHaveValue(
    "https://booksy.com/tr-tr/12345",
  );
  // The price range comes back as typed
  await expect(page.getByLabel("Fiyat (TL)").first()).toHaveValue("350-600");
});
