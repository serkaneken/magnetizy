import { expect, test } from "@playwright/test";
import { makeFounder } from "./db";

test("the founder finds a target customer and opens a visit card", async ({ page }) => {
  // Long flow with a real website scan
  test.setTimeout(90_000);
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
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText(/Ana teklif:/)).toBeVisible();
  await expect(page.getByText("Gizli müşteri testi").first()).toBeVisible();

  // Pre-visit assessment: no website yet, so the talk opens with the hosted page offer
  await expect(page.getByTestId("opening")).toContainText("Google'da aradım");
  await expect(page.getByText("🥕").first()).toBeVisible();

  // The founder's own evidence takes over the opening line
  await page.getByLabel("Mesajı attığın zaman").fill("2026-10-27T22:40");
  await page.getByLabel("Cevap gelmedi").check();
  await page.getByRole("button", { name: "Sonucu kaydet" }).click();
  await expect(page.getByTestId("opening")).toContainText("22:40");
  await expect(page.getByTestId("opening")).toContainText("WhatsApp'tan");
  await expect(page.getByTestId("gaps")).toContainText("(mesai dışı)");

  // A real website is scanned for what customers look for
  await page.locator("#prospect-website").fill("example.com");
  await page.getByRole("button", { name: "Siteyi tara" }).click();
  await expect(page.getByText("✗ WhatsApp butonu")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("gaps")).toContainText("WhatsApp butonu ya da sohbet kutusu yok");

  // Google check: explains a missing key, or shows the rating next to competitors when it is set
  await page.getByRole("button", { name: "Google'da kontrol et" }).click();
  await expect(page.getByTestId("google-check")).toContainText(/GOOGLE_MAPS_API_KEY|★|bulunamadı/);

  // A demo page in the prospect's own name and colors, ready to show on the phone
  await page.locator("#demo-name").fill("FitPower Kocamustafapaşa");
  await page.getByRole("textbox", { name: "Marka rengi" }).fill("#e11d48");
  await page.getByLabel("Hizmet 1", { exact: true }).fill("Aylık üyelik");
  await page.getByLabel("Fiyat (TL) 1", { exact: true }).fill("1.500");
  await page.getByRole("button", { name: "Demoyu oluştur" }).click();
  const ready = page.getByTestId("demo-ready");
  await expect(ready).toBeVisible();
  const demoUrl = (await ready.locator("code").textContent())!;

  const visitor = await page.context().browser()!.newPage();
  await visitor.goto(new URL(demoUrl).pathname);
  await expect(visitor.getByRole("heading", { name: "FitPower Kocamustafapaşa" })).toBeVisible();
  await expect(visitor.getByTestId("services")).toContainText("1.500 TL");
  // The hero is painted in the prospect's brand color
  await expect(visitor.locator("section").first()).toHaveCSS("background-color", "rgb(225, 29, 72)");
  await visitor.close();

  // On a phone the card is three tabs: one job at a time
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("opening")).toBeVisible();
  await expect(page.getByTestId("demo-ready")).toBeHidden();
  await page.getByRole("tab", { name: "Demo" }).click();
  await expect(page.getByTestId("demo-ready")).toBeVisible();
  await expect(page.getByTestId("opening")).toBeHidden();
  await page.getByRole("tab", { name: "Hazırlık" }).click();
  await expect(page.getByTestId("google-check")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });

  // Demos are not customers: they stay out of the command center
  const cardUrl = page.url();
  await page.goto("/tr/admin");
  await expect(page.getByText("FitPower Kocamustafapaşa")).toHaveCount(0);

  // "Let's start": the owner takes the demo over with a one-time link, nothing typed twice
  await page.goto(cardUrl);
  await page.getByRole("button", { name: "Devir linki oluştur" }).click();
  const handover = page.getByTestId("handover-ready");
  await expect(handover.locator("svg")).toBeVisible();
  const claimUrl = new URL((await page.getByTestId("handover-url").textContent())!).pathname;

  // Opened in the founder's own (signed-in) browser: never handed to the founder
  await page.goto(claimUrl);
  await expect(page.getByTestId("claim-founder")).toBeVisible();
  await expect(page.getByRole("button", { name: "Asistanımı hesabıma al" })).toHaveCount(0);

  const ownerContext = await page.context().browser()!.newContext();
  const owner = await ownerContext.newPage();
  await owner.goto(claimUrl);
  await expect(owner.getByText("FitPower Kocamustafapaşa için asistanın hazır")).toBeVisible();
  await owner.getByRole("link", { name: "Hesabımı oluştur ve devral" }).click();
  await owner.getByLabel("Adın").fill("Emre Test");
  await owner.getByLabel("E-posta").fill(`e2e+owner-${Date.now()}@example.com`);
  await owner.getByLabel("Şifre").fill("supersecret123");
  await owner.getByRole("button", { name: "Hesabı oluştur" }).click();
  // Back on the claim page, signed in: one click and the business is theirs
  await expect(owner).toHaveURL(new RegExp(`${claimUrl}$`));
  await owner.getByRole("button", { name: "Asistanımı hesabıma al" }).click();
  await expect(owner).toHaveURL(/\/tr\/dashboard$/);
  await expect(owner.getByText("FitPower Kocamustafapaşa").first()).toBeVisible();
  await expect(owner.getByText("Denemede 7 gün kaldı")).toBeVisible();

  // The link hands over once; afterwards it is the owner's way back to their business
  await owner.goto(claimUrl);
  await expect(owner.getByTestId("claim-claimed")).toContainText("zaten hesabına aldın");
  await owner.goto(claimUrl);
  await owner.getByRole("button", { name: "Panele git" }).click();
  await expect(owner).toHaveURL(/\/tr\/dashboard$/);
  await expect(owner.getByText("FitPower Kocamustafapaşa").first()).toBeVisible();
  await ownerContext.close();

  // Someone else opening the used link only sees where to sign in, nothing is handed over again
  const strangerContext = await page.context().browser()!.newContext();
  const stranger = await strangerContext.newPage();
  await stranger.goto(claimUrl);
  await expect(stranger.getByTestId("claim-claimed")).toContainText(
    "Devralırken kullandığın e-postayla giriş yap",
  );
  await expect(stranger.getByRole("button", { name: "Asistanımı hesabıma al" })).toHaveCount(0);
  await strangerContext.close();

  // The visit card no longer offers to build a demo for this customer
  await page.goto(cardUrl);
  await expect(page.getByTestId("demo-claimed")).toBeVisible();
  await expect(page.getByRole("button", { name: /Demoyu (yeniden )?oluştur/ })).toHaveCount(0);

  // Now a real customer: it shows up in the command center
  await page.goto("/tr/admin");
  await expect(page.getByText("FitPower Kocamustafapaşa").first()).toBeVisible();
});

test("the hunting list gives every sector a ready talk track", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Avcı Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/create-org$/);
  await makeFounder(email);

  await page.goto("/tr/admin");
  await page.getByRole("link", { name: "Av listem" }).click();
  await expect(page.getByRole("heading", { name: "Av listem" })).toBeVisible();

  const beauty = page.getByTestId("group-guzellik-bakim");
  const kuafor = beauty
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: "Kuaför / berber" }) });
  await kuafor.locator("summary").click();
  await expect(kuafor.getByText("🥕 İlk haftada")).toBeVisible();
  await expect(beauty.getByText("Gizli müşteri sorusu")).toBeVisible();
  await kuafor.getByRole("link", { name: "Bu sektörde işletme bul" }).click();
  await expect(page).toHaveURL(/\/tr\/admin\/prospects\?template=/);
});
