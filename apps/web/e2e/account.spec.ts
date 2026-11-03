import { expect, test, type Page } from "@playwright/test";
import { makeFounder } from "./db";

async function signUp(page: Page, email: string, business: string, name = "Ayşe Test"): Promise<void> {
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill(name);
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill(business);
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/tr/sign-in");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill(password);
  await page.getByRole("button", { name: "Giriş yap" }).click();
}

const unique = () => `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

test("a member changes their name and password from their account", async ({ page }) => {
  const email = unique();
  await signUp(page, email, "Yıldız Kuaför");
  await page.getByRole("link", { name: "Hesabım" }).click();
  await expect(page.getByText(`Giriş e-postan: ${email}`)).toBeVisible();

  await page.getByLabel("Ad soyad").fill("Ayşe Yıldız");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Kaydedildi.")).toBeVisible();

  await page.getByLabel("Şu anki şifren").fill("wrong-password");
  await page.getByLabel("Yeni şifre", { exact: true }).fill("newsecret456");
  await page.getByLabel("Yeni şifre (tekrar)").fill("newsecret456");
  await page.getByRole("button", { name: "Şifremi değiştir" }).click();
  await expect(page.getByText("Şu anki şifren yanlış")).toBeVisible();

  await page.getByLabel("Şu anki şifren").fill("supersecret123");
  await page.getByLabel("Yeni şifre", { exact: true }).fill("newsecret456");
  await page.getByLabel("Yeni şifre (tekrar)").fill("newsecret456");
  await page.getByRole("button", { name: "Şifremi değiştir" }).click();
  await expect(page.getByText("Şifren değişti.")).toBeVisible();

  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page).toHaveURL(/\/tr$/);
  await signIn(page, email, "newsecret456");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Merhaba, Ayşe Yıldız" })).toBeVisible();
});

test("the founder sends a customer who forgot their password a one-time link", async ({ page, browser }) => {
  // A customer with a business
  const customerEmail = unique();
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  await signUp(customer, customerEmail, `Unutkan Kuaför ${Date.now()}`, "Unutkan Test");
  await customerContext.close();

  // The founder finds them in the command center
  const founderEmail = unique();
  await signUp(page, founderEmail, "Kurucu İşletme");
  await makeFounder(founderEmail);
  await page.goto("/tr/admin");
  const row = page.getByRole("row").filter({ hasText: customerEmail });
  await row.getByRole("button", { name: "Şifre linki" }).click();
  const url = new URL((await row.getByTestId("reset-link").locator("code").textContent())!).pathname;

  // The customer opens it, sets a new password and signs in with it
  const resetContext = await browser.newContext();
  const reset = await resetContext.newPage();
  await reset.goto("/tr/sign-in");
  await reset.getByText("Şifremi unuttum").click();
  await expect(reset.getByText("Bize WhatsApp'tan yaz")).toBeVisible();
  await reset.goto(url);
  await expect(reset.getByText("Merhaba Unutkan Test, yeni şifreni belirle")).toBeVisible();
  await reset.getByLabel("Yeni şifre", { exact: true }).fill("fresh-pass-789");
  await reset.getByLabel("Yeni şifre (tekrar)").fill("fresh-pass-789");
  await reset.getByRole("button", { name: "Şifremi kaydet" }).click();
  await expect(reset.getByText("Şifren güncellendi.")).toBeVisible();
  await signIn(reset, customerEmail, "fresh-pass-789");
  await expect(reset).toHaveURL(/\/tr\/dashboard$/);

  // The link works once
  await reset.goto(url);
  await expect(reset.getByTestId("reset-invalid")).toBeVisible();
  await resetContext.close();
});
