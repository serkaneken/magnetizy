import { expect, test, type Page } from "@playwright/test";
import { moveAppointmentToPast } from "./db";
import { xlsx } from "./xlsx";

/** Signs up, enters a priced service with the default hours (Mon-Sat), opens the business page. */
async function businessWithPage(page: Page): Promise<{ key: string; email: string }> {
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
  await page.getByLabel("Fiyat (TL)").fill("400");
  await page.getByRole("button", { name: "Kaydet ve devam et" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await page.goto("/tr/settings/channel");
  await page.getByRole("button", { name: "Sohbet kutumu oluştur" }).click();
  const pageUrl = (await page.getByTestId("page-url").textContent())!;
  return { key: /\/c\/([A-Za-z0-9_-]{24})$/.exec(pageUrl)![1]!, email };
}

/** The next Wednesday at least two days away, as the date input wants it. */
function nextWednesday(): string {
  const d = new Date(Date.now() + 2 * 86_400_000);
  while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test("a customer books with the form on the business page; no assistant needed", async ({
  page,
  browser,
}) => {
  const { key } = await businessWithPage(page);

  const visitor = await browser.newPage();
  await visitor.goto(`/tr/c/${key}`);
  await visitor.getByRole("button", { name: "📅 Randevu al" }).click();
  const form = visitor.getByTestId("booking");
  await form.getByLabel("Gün").fill(nextWednesday());
  await form.getByLabel("Saat").selectOption("14:00");
  await form.getByLabel("Adınız").fill("Ayşe Form");
  await form.getByLabel("Telefonunuz").fill("0532 111 22 33");
  await form.getByRole("button", { name: "Randevu iste" }).click();
  await expect(visitor.getByTestId("booking-done")).toContainText("Talebiniz alındı: Saç kesimi");

  // Coming back shows where the request stands
  await visitor.reload();
  await expect(visitor.getByTestId("booking-existing")).toContainText("Talebiniz onay bekliyor: Saç kesimi");
  // Sunday is closed: no times to pick
  const sunday = new Date(`${nextWednesday()}T12:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() + 4);
  await form.getByLabel("Gün").fill(sunday.toISOString().slice(0, 10));
  await expect(visitor.getByTestId("booking-closed-day")).toBeVisible();
  await expect(form.getByRole("button", { name: "Randevu iste" })).toBeDisabled();

  // The owner sees the request with the price from the list and confirms it
  await page.goto("/tr/appointments");
  const request = page.getByTestId("appointment-pending");
  await expect(request).toContainText("Ayşe Form");
  await expect(request).toContainText("400 TL");
  await request.getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Müşteriye haber verildi.")).toBeVisible();
  // The customer may never open the page again: one tap tells them on WhatsApp
  await expect(page.getByTestId("appointment-whatsapp")).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/905321112233\?text=/,
  );

  await visitor.reload();
  await expect(visitor.getByTestId("booking-existing")).toContainText("✓ Randevunuz onaylandı: Saç kesimi");
  // The form is also in the chat, for when nobody can answer
  await visitor.getByRole("button", { name: "💬 Hemen yaz" }).click();
  await expect(visitor.getByTestId("public-customer").first()).toContainText("Randevu talebi: Saç kesimi");
  await visitor.close();
});

test("an open slot goes to the first customer who asks and its money is counted", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { key } = await businessWithPage(page);

  await page.goto("/tr/open-slots");
  await page.getByTestId("slot-form").getByLabel("Saat").fill("11:00");
  await page.getByRole("button", { name: "🎯 Boş saati aç" }).click();
  const slot = page.getByTestId("open-slot");
  await expect(slot).toContainText("Bekliyor");
  await expect(slot).toContainText("Saç kesimi · 400 TL");
  const link = await slot.getByLabel("Boş saat linki").inputValue();
  expect(link).toContain(`/tr/c/${key}?slot=`);
  await expect(slot.getByRole("link", { name: "WhatsApp'ta paylaş" })).toHaveAttribute(
    "href",
    new RegExp(`^https://wa\\.me/\\?text=.*${encodeURIComponent(link).replaceAll("?", "\\?")}`),
  );

  // The first customer takes it
  const first = await browser.newPage();
  await first.goto(link);
  await expect(first.getByTestId("booking-slot")).toContainText("Saç kesimi");
  await first.getByLabel("Adınız").fill("Elif İlk");
  await first.getByLabel("Telefonunuz").fill("05322223344");
  await first.getByRole("button", { name: "Bu saati ayır" }).click();
  await expect(first.getByTestId("booking-done")).toBeVisible();
  await first.close();

  // A second customer with the same link is told and offered the regular form
  const second = await browser.newPage();
  await second.goto(link);
  await expect(second.getByTestId("booking")).toContainText("Bu saati az önce başka biri aldı");
  await expect(second.getByTestId("booking-slot")).toHaveCount(0);
  await second.close();

  await page.reload();
  await expect(slot).toContainText("Talep geldi: Elif İlk");
  await slot.getByRole("link", { name: "Talebi onayla" }).click();
  await expect(page).toHaveURL(/\/tr\/appointments$/);
  await page.getByTestId("appointment-pending").getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Müşteriye haber verildi.")).toBeVisible();

  await page.goto("/tr/open-slots");
  await expect(page.getByTestId("open-slot")).toContainText("Doldu ✓ Elif İlk");
  await expect(page.getByTestId("slot-results")).toContainText("1 randevu geldi: 400 TL");

  // Another free time, offered to sleeping customers from the owner's own list
  await page.getByTestId("slot-form").getByLabel("Saat").fill("15:30");
  await page.getByRole("button", { name: "🎯 Boş saati aç" }).click();
  await expect(page.getByTestId("open-slot").filter({ hasText: "Bekliyor" })).toBeVisible();
  await page.getByLabel("Müşteri listesi (Excel veya CSV)").setInputFiles({
    name: "musteriler.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: xlsx([
      ["Ad Soyad", "Telefon", "Son Ziyaret", "Toplam Harcama"],
      ["Zeynep Kara", "0533 444 55 66", { daysAgo: 80 }, 3000],
      ["Ali Veli", "0533 777 88 99", { daysAgo: 5 }, 900],
    ]),
  });
  const invite = page.getByTestId("invite-link");
  await expect(invite).toHaveCount(1);
  await expect(invite).toHaveAttribute("href", /^https:\/\/wa\.me\/905334445566\?text=Merhaba%20Zeynep%2C/);
  await invite.evaluate((a) => a.removeAttribute("target"));
  await invite.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
  await invite.click();
  await expect(invite).toContainText("Gönderildi");
});

test("a closed slot or a made-up slot link books nothing", async ({ page, browser }) => {
  const { key } = await businessWithPage(page);
  await page.goto("/tr/open-slots");
  await page.getByRole("button", { name: "🎯 Boş saati aç" }).click();
  const slot = page.getByTestId("open-slot");
  const link = await slot.getByLabel("Boş saat linki").inputValue();
  await slot.getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByTestId("open-slot")).toHaveCount(0);

  const visitor = await browser.newPage();
  await visitor.goto(link);
  await expect(visitor.getByTestId("booking")).toContainText("Bu boş saat artık geçerli değil");
  // A made-up slot id is just the business page
  await visitor.goto(`/tr/c/${key}?slot=${crypto.randomUUID()}`);
  await expect(visitor.getByTestId("booking-slot")).toHaveCount(0);
  await visitor.close();
});

test("bring a friend: the friend comes, both rewards unlock and the money is counted", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { key, email } = await businessWithPage(page);

  await page.goto("/tr/referrals");
  await expect(page.getByTestId("referral-state")).toHaveText("Kapalı");
  await page.getByRole("button", { name: "Kuaför / güzellik" }).click();
  await expect(page.getByTestId("referral-preview")).toContainText("ona ilk gelişinde %15 indirim");
  await page.getByRole("button", { name: "🎁 Arkadaşını getir'i aç" }).click();
  await expect(page.getByTestId("referral-state")).toHaveText("Açık");

  // Ayşe books and is confirmed: her confirmation carries her own link
  const ayse = await browser.newPage();
  await ayse.goto(`/tr/c/${key}`);
  const form = ayse.getByTestId("booking");
  await form.getByLabel("Gün").fill(nextWednesday());
  await form.getByLabel("Saat").selectOption("14:00");
  await form.getByLabel("Adınız").fill("Ayşe Yılmaz");
  await form.getByLabel("Telefonunuz").fill("0532 111 22 33");
  await form.getByRole("button", { name: "Randevu iste" }).click();
  await expect(ayse.getByTestId("booking-done")).toBeVisible();
  await page.goto("/tr/appointments");
  await page.getByTestId("appointment-pending").getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByTestId("appointment-whatsapp")).toHaveAttribute("href", /%3Fref%3D[a-z0-9]{8}/);

  await ayse.reload();
  const share = ayse.getByTestId("referral-share");
  await expect(share).toContainText("Arkadaşını getir, ikiniz de kazanın");
  const shareHref = decodeURIComponent(
    (await share.getByRole("link", { name: "WhatsApp'tan gönder" }).getAttribute("href"))!,
  );
  const link = /(https?:\/\/\S+\?ref=[a-z0-9]{8})/.exec(shareHref)![1]!;
  // Her own link does not make her a new customer of her own
  await ayse.goto(link);
  await expect(ayse.getByTestId("booking-invite")).toContainText("Ayşe seni davet etti");
  await ayse.close();

  // The friend opens the link and books
  const friend = await browser.newPage();
  await friend.goto(link);
  await expect(friend.getByTestId("booking-invite")).toContainText(
    "Ayşe seni davet etti: ilk gelişinde %15 indirim",
  );
  await friend.getByTestId("booking").getByLabel("Saat").selectOption("16:00");
  await friend.getByLabel("Adınız").fill("Burak Can");
  await friend.getByLabel("Telefonunuz").fill("0533 444 55 66");
  await friend.getByRole("button", { name: "Randevu iste" }).click();
  await expect(friend.getByTestId("booking-done")).toBeVisible();
  await friend.close();

  // The owner sees who brought the friend and what to give them
  await page.goto("/tr/appointments");
  const request = page.getByTestId("appointment-pending");
  await expect(request.getByTestId("appointment-referred")).toContainText(
    "Ayşe getirdi. Bu ziyarette arkadaş ödülünü uygula: ilk gelişinde %15 indirim",
  );
  await request.getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Müşteriye haber verildi.")).toBeVisible();

  // After the visit: "came" unlocks Ayşe's reward, and the owner tells her in one tap
  await moveAppointmentToPast(email, "Burak Can");
  await page.reload();
  const burak = page.getByTestId("attendance-row").filter({ hasText: "Burak Can" });
  await expect(burak).toContainText("Ayşe getirdi");
  await burak.getByRole("button", { name: "✓ Geldi" }).click();
  await expect(burak.getByTestId("referral-earned")).toContainText("Burak Can ilk kez geldi");
  await expect(burak.getByRole("link", { name: "WhatsApp'tan haber ver: Ayşe" })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/905321112233\?text=/,
  );

  // Ayşe's next visit: the reward is given at the counter
  await moveAppointmentToPast(email, "Ayşe Yılmaz");
  await page.reload();
  const due = page.getByTestId("attendance-row").filter({ hasText: "Ayşe Yılmaz" }).getByTestId("reward-due");
  await expect(due).toContainText(
    "Burak adlı arkadaşını getirdi. Ödülü: bir sonraki işleminde 100 TL indirim",
  );
  await due.getByRole("button", { name: "Ödülü verdim" }).click();
  await expect(due).toContainText("Ödül verildi");

  await page.goto("/tr/referrals");
  await expect(page.getByTestId("referral-results")).toContainText("1 yeni müşteri geldi: 400 TL");
  await expect(page.getByTestId("referral-item")).toContainText("Ödül verildi");
  await page.goto("/tr/results");
  await expect(page.getByTestId("results-referrals")).toContainText("1 yeni müşteri geldi: 400 TL");
});
