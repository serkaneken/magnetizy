import { expect, test } from "@playwright/test";
import { xlsx } from "./xlsx";

const DAY = 86_400_000;
const trDate = (daysAgo: number) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
};

// The way Turkish Excel saves CSV: semicolons, a BOM, Turkish headers
const csv =
  "﻿" +
  [
    "Müşteri No;Adı Soyadı;GSM;Son İşlem Tarihi;Toplam Tutar;İşlem Sayısı",
    `1;Ayşe Yılmaz;0532 111 22 33;${trDate(10)};3.500;10`,
    `2;Elif Kaya;0532 222 33 44;${trDate(60)};9.000;20`,
    `3;Can Demir;0532 333 44 55;${trDate(90)};1.200;4`,
    `4;Deniz Ak;0532 444 55 66;${trDate(200)};800;2`,
  ].join("\r\n");

test("an owner sees who stopped coming and what it is worth, without uploading the list", async ({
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

  await page.goto("/tr/results");
  await page.getByRole("link", { name: "Uyuyan müşteri raporunu çıkar" }).click();
  await expect(page).toHaveURL(/\/tr\/win-back$/);
  await page
    .getByLabel("İşletme türü")
    .waitFor({ state: "detached" })
    .catch(() => {});

  // From here on, nothing may be sent: the list stays in the browser
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  await page.getByLabel("Müşteri listesi (Excel veya CSV)").setInputFiles({
    name: "musteriler.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.getByLabel("İşletme türü").selectOption("beauty");

  const headline = page.getByTestId("sleeping-headline");
  // Three are away (two sleeping, one lost); the two sleeping ones can still be won back
  await expect(headline).toContainText("4 müşterinden 3 tanesi 45 günden uzun süredir gelmiyor.");
  // 14.500 TL over 36 visits ≈ 403 TL a visit, for two sleeping customers
  await expect(headline).toContainText(
    "2 tanesini geri kazanmak için hâlâ geç değil: bir kez gelseler ≈ 806 TL",
  );
  await expect(page.getByTestId("sleeping-top")).toContainText("Elif Kaya");
  await expect(page.getByTestId("sleeping-top")).toContainText("•••• 3344");
  await expect(page.getByTestId("sleeping-top")).not.toContainText("0532 222 33 44");

  // The owner's own average replaces the list's
  await page.getByLabel("Ortalama sepet (TL)").fill("1000");
  await expect(headline).toContainText("≈ 2.000 TL");

  // A wrong guess can be corrected: without the date column there is nothing to judge by
  await page.getByText(/sütunları kontrol et/).click();
  await page.getByTestId("column-lastVisit").selectOption("");
  await expect(page.getByText("Son geliş tarihi okunamadı.")).toBeVisible();

  expect(sent).toEqual([]);

  // The founder's version is for founders only
  await page.goto("/tr/admin/sleeping");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
});

test("a vet's real Excel export, with Excel date cells and pet names", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Vet Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Pati Veteriner");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await page.goto("/tr/win-back");
  await page.getByLabel("Müşteri listesi (Excel veya CSV)").setInputFiles({
    name: "hastalar.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: xlsx([
      ["Hasta Sahibi", "Hayvan Adı", "Telefon", "Son Ziyaret", "Tutar"],
      ["Ayşe Yılmaz", "Pamuk", "05321112233", { daysAgo: 30 }, 1500],
      ["Elif Kaya", "Karabaş", "05322223344", { daysAgo: 250 }, 4200],
      ["Can Demir", "Boncuk", "05323334455", { daysAgo: 400 }, 900],
    ]),
  });
  await page.getByLabel("İşletme türü").selectOption("vet");
  // For a vet: 30 days is normal, 250 days is sleeping, 400 days is lost
  await expect(page.getByTestId("sleeping-headline")).toContainText(
    "3 müşterinden 2 tanesi 180 günden uzun süredir gelmiyor.",
  );
  await expect(page.getByTestId("sleeping-top")).toContainText("Elif Kaya · Karabaş");
  await expect(page.getByTestId("sleeping-top")).toContainText("250 gündür yok");
});
