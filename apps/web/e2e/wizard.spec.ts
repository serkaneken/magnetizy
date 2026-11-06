import { expect, test, type Page } from "@playwright/test";

async function signUpWithOrganization(page: Page): Promise<void> {
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page
    .getByLabel("E-posta")
    .fill(`e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`);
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
  await expect(page.getByRole("link", { name: "Bilgi ekle" })).toBeVisible();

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

/** Finishes the sector and details steps with minimal valid input. */
async function completeDetails(page: Page): Promise<void> {
  await page.goto("/tr/onboarding/sector");
  await page.getByRole("button", { name: /Kuaför \/ berber/ }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/details$/);
  await page.getByLabel("Açık adres").fill("Bağdat Cad. No: 10, Kadıköy");
  await page.getByLabel("Şehir").fill("İstanbul");
  await page.getByLabel("Telefon").fill("+90 532 000 00 00");
  await page.getByLabel("Hizmet", { exact: true }).fill("Saç kesimi");
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
}

test("fill the knowledge base and search it", async ({ page }) => {
  await signUpWithOrganization(page);
  await completeDetails(page);

  await page.getByRole("link", { name: "Bilgi ekle" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/knowledge$/);
  await expect(page.getByText("Adım 3/5")).toBeVisible();

  // Internal addresses are refused before anything is fetched
  await page.getByLabel("Web sitenin adresi").fill("http://127.0.0.1/admin");
  await page.getByRole("button", { name: "Siteyi ekle" }).click();
  await expect(page.getByText("Geçerli bir web sitesi adresi gir.")).toBeVisible();

  await page.getByRole("tab", { name: "Metin yaz" }).click();
  await page.getByLabel("Başlık").fill("Sık sorulan sorular");
  await page
    .getByLabel("Metin")
    .fill(
      "Otoparkımız binanın arkasında ve ücretsizdir.\n\nKredi kartı ile ödeme kabul ediyoruz.\n\nPazar günleri kapalıyız.",
    );
  await page.getByRole("button", { name: "Metni ekle" }).click();

  // The worker indexes it in the background; the list refreshes until it is ready
  const source = page.getByTestId("source").filter({ hasText: "Sık sorulan sorular" });
  await expect(source.getByText("Hazır")).toBeVisible({ timeout: 20_000 });
  await expect(source.getByText("1 parça")).toBeVisible();

  await page.getByRole("textbox", { name: "Asistan ne bulur? Dene" }).fill("otopark var mı?");
  await page.getByRole("button", { name: "Ara", exact: true }).click();
  await expect(page.getByRole("list", { name: "Asistan ne bulur? Dene" })).toContainText("Otoparkımız");

  await page.getByRole("link", { name: "Devam et" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
  await expect(page.getByRole("link", { name: "Test sohbetini aç" })).toBeVisible();
});

test("try the assistant: it never breaks and explains every handover", async ({ page }) => {
  await signUpWithOrganization(page);
  await completeDetails(page);
  await page.goto("/tr/onboarding/knowledge");
  await page.getByRole("tab", { name: "Metin yaz" }).click();
  await page.getByLabel("Başlık").fill("SSS");
  await page.getByLabel("Metin").fill("Otoparkımız binanın arkasında ve ücretsizdir.");
  await page.getByRole("button", { name: "Metni ekle" }).click();
  // Wait until the source is stored; navigating earlier would abort the save
  await expect(page.getByTestId("source").first()).toBeVisible();
  await page.getByRole("link", { name: "Devam et" }).click();

  await page.getByRole("link", { name: "Test sohbetini aç" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/test$/);
  await expect(page.getByText("Adım 4/5")).toBeVisible();

  await page.getByRole("button", { name: "Fiyatlarınız nedir?" }).click();
  await expect(page.getByTestId("chat-customer")).toHaveText(/Fiyatlarınız nedir\?/);
  // Whether or not the AI is reachable, the customer gets an answer and the owner sees why
  const answer = page.getByTestId("chat-assistant").last();
  await expect(answer).toBeVisible({ timeout: 30_000 });
  await expect(answer.getByText(/Asistan cevapladı|İşletmeye aktarıldı/)).toBeVisible();

  // Card numbers never reach the model or the database
  await page.getByLabel("Müşteri gibi bir mesaj yaz…").fill("Kartım 4111 1111 1111 1111");
  await page.getByRole("button", { name: "Gönder" }).click();
  await expect(page.getByText("[kart numarası gizlendi]")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("4111 1111 1111 1111")).toHaveCount(0);

  await page.getByRole("link", { name: "Devam et" }).click();
  await expect(page.getByRole("link", { name: "Kanal bağla" })).toBeVisible();
});

test("go live: a public business page and a widget for any website", async ({ page, browser }) => {
  await signUpWithOrganization(page);
  await completeDetails(page);
  await page.goto("/tr/onboarding/knowledge");
  await page.getByRole("tab", { name: "Metin yaz" }).click();
  await page.getByLabel("Başlık").fill("SSS");
  await page.getByLabel("Metin").fill("Otoparkımız binanın arkasında ve ücretsizdir.");
  await page.getByRole("button", { name: "Metni ekle" }).click();
  // Wait until the source is stored; navigating earlier would abort the save
  await expect(page.getByTestId("source").first()).toBeVisible();
  await page.goto("/tr/onboarding/test");
  await page.getByRole("button", { name: "Bugün açık mısınız?" }).click();
  await expect(page.getByTestId("chat-assistant")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Devam et" }).click();

  await page.getByRole("link", { name: "Kanal bağla" }).click();
  await expect(page).toHaveURL(/\/tr\/onboarding\/channel$/);
  await page.getByRole("button", { name: "Sohbet kutumu oluştur" }).click();
  const pageUrl = (await page.getByTestId("page-url").textContent())!;
  const key = /\/c\/([A-Za-z0-9_-]{24})$/.exec(pageUrl)![1]!;
  await page.getByRole("link", { name: "Kurulumu bitir" }).click();
  await expect(page.getByText("Kurulum tamam.")).toBeVisible();

  // Setup is done: the wizard is closed and its pages open the matching settings
  await page.goto("/tr/onboarding/knowledge");
  await expect(page).toHaveURL(/\/tr\/settings\/knowledge$/);
  await page.getByRole("link", { name: "İşletme bilgileri" }).click();
  await expect(page).toHaveURL(/\/tr\/settings\/business$/);
  await page.getByLabel("Fiyat (TL)").first().fill("400");
  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect(page.getByText("Kaydedildi.")).toBeVisible();
  await expect(page).toHaveURL(/\/tr\/settings\/business$/);

  // A visitor who is not signed in, on the hosted page
  const visitor = await browser.newPage();
  await visitor.goto(`/tr/c/${key}`);
  await expect(visitor.getByRole("heading", { name: "Yıldız Kuaför" })).toBeVisible();
  await expect(visitor.getByTestId("services")).toContainText("Saç kesimi");
  await expect(visitor.getByTestId("services")).toContainText("400 TL");
  await expect(visitor.getByText("Pazartesi")).toBeVisible();
  // The chat opens from the hero's "Hemen yaz" button
  await visitor.getByRole("button", { name: "💬 Hemen yaz" }).click();
  await visitor.getByLabel("Mesajınızı yazın…").fill("Otopark var mı?");
  await visitor.getByRole("button", { name: "Gönder" }).click();
  await expect(visitor.getByTestId("public-assistant")).toBeVisible({ timeout: 30_000 });
  // Guardrail decisions and sources are for the owner only
  await expect(visitor.getByText(/İşletmeye aktarıldı|Asistan cevapladı/)).toHaveCount(0);

  // The same chat embedded on someone else's website through the widget
  await visitor.setContent(
    `<html><body><h1>Salonun kendi sitesi</h1><script src="${new URL(pageUrl).origin}/widget.js" data-key="${key}" data-lang="tr"></script></body></html>`,
  );
  await visitor.getByRole("button", { name: "Sohbeti aç" }).click();
  const widget = visitor.frameLocator('iframe[title="Sohbet"]');
  await expect(widget.getByText("Yıldız Kuaför", { exact: true })).toBeVisible();
  await expect(widget.getByText("Otopark var mı?")).toBeVisible();

  // Unknown keys show the not-found page (streamed, so the status code stays 200)
  await visitor.goto("/tr/c/AAAAAAAAAAAAAAAAAAAAAAAA");
  await expect(visitor.getByText("could not be found")).toBeVisible();
  await visitor.close();
});

/** Runs the whole setup and creates the web chat; returns the hosted page's key. */
async function goLive(page: Page): Promise<string> {
  await signUpWithOrganization(page);
  await completeDetails(page);
  await page.goto("/tr/onboarding/knowledge");
  await page.getByRole("tab", { name: "Metin yaz" }).click();
  await page.getByLabel("Başlık").fill("SSS");
  await page.getByLabel("Metin").fill("Otoparkımız binanın arkasında ve ücretsizdir.");
  await page.getByRole("button", { name: "Metni ekle" }).click();
  // Wait until the source is stored; navigating earlier would abort the save
  await expect(page.getByTestId("source").first()).toBeVisible();
  await page.goto("/tr/onboarding/test");
  await page.getByRole("button", { name: "Bugün açık mısınız?" }).click();
  await expect(page.getByTestId("chat-assistant")).toBeVisible({ timeout: 30_000 });
  await page.goto("/tr/onboarding/channel");
  await page.getByRole("button", { name: "Sohbet kutumu oluştur" }).click();
  const pageUrl = (await page.getByTestId("page-url").textContent())!;
  return /\/c\/([A-Za-z0-9_-]{24})$/.exec(pageUrl)![1]!;
}

test("inbox: a handed-over customer gets a person's reply, live", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const key = await goLive(page);

  const visitor = await browser.newPage();
  await visitor.goto(`/tr/c/${key}`);
  await visitor.getByRole("button", { name: "💬 Hemen yaz" }).click();
  await visitor.getByLabel("Mesajınızı yazın…").fill("Yetkiliyle görüşmek istiyorum");
  await visitor.getByRole("button", { name: "Gönder" }).click();
  await expect(visitor.getByTestId("public-assistant")).toBeVisible({ timeout: 30_000 });

  // The waiting customer is the dashboard's one next action
  await page.goto("/tr/dashboard");
  await expect(page.getByText("1 müşteri cevabını bekliyor")).toBeVisible();
  await page.getByRole("link", { name: "Gelen kutusunu aç" }).click();
  await expect(page).toHaveURL(/\/tr\/inbox$/);
  const item = page.getByTestId("inbox-item").first();
  await expect(item).toContainText("Bekliyor");
  await item.click();
  await expect(page.getByTestId("conversation-state")).toContainText("cevap bekliyor");

  await page.getByLabel("Müşteriye cevap yaz…").fill("Merhaba, ben Ayşe. Hemen yardımcı olayım.");
  await page.getByRole("button", { name: "Gönder" }).click();
  await expect(page.getByTestId("conversation-state")).toContainText("Konuşma sende");

  // The visitor sees the business's reply without reloading
  await expect(visitor.getByText("Merhaba, ben Ayşe. Hemen yardımcı olayım.")).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Asistana geri ver" }).click();
  await expect(page.getByTestId("conversation-state")).toContainText("Asistan cevaplıyor");

  // Closing keeps the customer's history and shows where it ended
  await page.getByRole("button", { name: "Konuşmayı kapat" }).click();
  await expect(page.getByTestId("conversation-state")).toContainText("kapandı");
  await expect(visitor.getByTestId("public-closed")).toBeVisible({ timeout: 15_000 });
  await expect(visitor.getByText("Merhaba, ben Ayşe. Hemen yardımcı olayım.")).toBeVisible();

  // Writing again reopens the same conversation instead of starting a new one
  await visitor.getByLabel("Mesajınızı yazın…").fill("Bir sorum daha var");
  await visitor.getByRole("button", { name: "Gönder" }).click();
  await expect(visitor.getByTestId("public-assistant").last()).toBeVisible({ timeout: 30_000 });
  await page.goto("/tr/inbox");
  await expect(page.getByTestId("inbox-item")).toHaveCount(1);
  await page.getByTestId("inbox-item").first().click();
  await expect(page.getByTestId("message-closed")).toBeVisible();
  await expect(page.getByText("Bir sorum daha var")).toBeVisible();
  await visitor.close();

  // The results screen counts the customer the business answered, from recorded events
  await page.getByRole("link", { name: "Sonuçlarım" }).click();
  await expect(page).toHaveURL(/\/tr\/results$/);
  await expect(page.getByTestId("results-headline")).toContainText("1 müşteriye cevap verdim");
  await page.getByRole("link", { name: "Hedef belirle" }).click();
  await page.getByLabel("Ayda kaç yeni müşteri istiyorsun? (isteğe bağlı)").fill("20");
  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect(page.getByText("Kaydedildi.")).toBeVisible();
  await page.goto("/tr/results");
  await expect(page.getByText("Son 30 günde 1 / 20 yeni müşteri")).toBeVisible();
  // "Get found": connect the Google listing from settings
  await page.getByRole("link", { name: "Google kaydını bağla" }).click();
  await expect(page).toHaveURL(/\/tr\/settings\/google$/);
  await expect(page.getByRole("heading", { name: "Google Haritalar kaydın" })).toBeVisible();
  await page.goto("/tr/dashboard");
  await expect(page.getByTestId("week-strip")).toContainText("1");
});

test("later steps cannot be opened before the sector is chosen", async ({ page }) => {
  await signUpWithOrganization(page);
  await page.goto("/tr/onboarding/details");
  await expect(page).toHaveURL(/\/tr\/dashboard$/);
});
