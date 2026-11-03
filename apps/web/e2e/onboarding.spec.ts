import { expect, test } from "@playwright/test";
import { replaceUsersOrganization } from "./db";

test("sign up, create an organization and land on the dashboard", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

  await page.goto("/tr");
  await page.getByRole("link", { name: "Ücretsiz denemeyi başlat" }).click();

  await expect(page).toHaveURL(/\/tr\/sign-up$/);
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();

  await expect(page).toHaveURL(/\/tr\/onboarding\/create-org$/);
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();

  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Merhaba, Ayşe Test" })).toBeVisible();
  await expect(page.getByText("Denemede 7 gün kaldı")).toBeVisible();
  await expect(page.getByText("Sektörünü seç")).toBeVisible();
});

test("protected pages redirect to sign-in", async ({ page }) => {
  await page.goto("/en/dashboard");
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});

test("non-founders cannot open the admin panel", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/en/sign-up");
  await page.getByLabel("Your name").fill("Staff User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("supersecret123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/en\/onboarding\/create-org$/);

  await page.goto("/en/admin");
  await expect(page).not.toHaveURL(/\/en\/admin$/);
});

test("signing in again continues in the existing business", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Tekrar Giren");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Selam Kuaför");
  // One click is enough: the dashboard sees the new business right away
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByText("Selam Kuaför")).toBeVisible();

  await page.getByRole("button", { name: "Çıkış yap" }).click();
  // Signing out finishes on the landing page; only then is the session gone
  await expect(page).toHaveURL(/\/tr$/);
  await page.goto("/tr/sign-in");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByText("Selam Kuaför")).toBeVisible();

  // Members can't create a second business by accident
  await page.goto("/tr/onboarding/create-org");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  // Signed in: "Ücretsiz dene" and sign-in lead to the dashboard, not to forms
  await page.goto("/tr/sign-up");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await page.goto("/tr/sign-in");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
});

test("a session whose business was deleted continues in the remaining one", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Silinen İşletme");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Eski İşletme");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await replaceUsersOrganization(email, "Kalan İşletme");
  await page.goto("/tr/dashboard");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByText("Kalan İşletme")).toBeVisible();
});

test("the back button returns to the landing page section", async ({ page }) => {
  await page.goto("/tr");
  await page.getByRole("link", { name: "SSS" }).click();
  await expect(page).toHaveURL(/\/tr#faq$/);
  await page.getByRole("link", { name: "Ücretsiz dene" }).first().click();
  await expect(page).toHaveURL(/\/tr\/sign-up$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/tr#faq$/);
  // The landing page is shown again, not the sign-up form under a landing URL
  await expect(page.getByRole("heading", { name: "Sık sorulan sorular" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hesap oluştur" })).toHaveCount(0);
});

test("the language menu switches the language and back, staying on the same page", async ({ page }) => {
  await page.goto("/tr");
  await page.getByRole("button", { name: "Dil / Language" }).first().click();
  await page.getByRole("menuitem", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("turns messages into bookings");
  await page.getByRole("button", { name: "Dil / Language" }).first().click();
  await page.getByRole("menuitem", { name: "Türkçe" }).click();
  await expect(page).toHaveURL(/\/tr$/);
});
