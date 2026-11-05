import { expect, test } from "@playwright/test";
import { countPushDevices, seedAppointmentRequest } from "./db";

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

  // Confirmed appointments move to the agenda table, grouped by day
  await page.reload();
  const row = page.getByTestId("upcoming-row").filter({ hasText: "Saç kesimi + Fön" });
  await expect(row).toContainText("Can");
  await expect(row).toContainText("450 TL");
  await expect(page.getByTestId("upcoming-table")).toContainText("1 randevu");

  // The customer sees the confirmation in their chat
  await page.getByRole("link", { name: "Gelen kutusu" }).click();
  await page.getByTestId("inbox-item").first().click();
  await expect(page.getByText(/Randevunuz onaylandı: Saç kesimi \+ Fön/)).toBeVisible();

  // Results show real money, from the price list
  await page.goto("/tr/results");
  await expect(page.getByTestId("results-sales")).toContainText("Onaylanan 1 randevu: 450 TL");
});

test("the owner turns on phone notifications for new requests", async ({ page }) => {
  // Headless Chromium always reports notifications as blocked and has no push service, so the
  // browser side is stood in for; everything from the button to the stored device is real.
  await page.addInitScript(() => {
    let permission = "default";
    const subscription = {
      endpoint: `https://push.example.com/e2e-${Date.now()}`,
      toJSON: () => ({
        endpoint: subscription.endpoint,
        keys: { p256dh: "p256dh-e2e-key-0123456789", auth: "auth-e2e-key-0123" },
      }),
      unsubscribe: async () => true,
    };
    let subscribed = false;
    const registration = {
      pushManager: {
        subscribe: async () => {
          subscribed = true;
          return subscription;
        },
        getSubscription: async () => (subscribed ? subscription : null),
      },
    };
    Object.defineProperty(window, "Notification", {
      value: {
        get permission() {
          return permission;
        },
        requestPermission: async () => (permission = "granted"),
      },
    });
    Object.defineProperty(window, "PushManager", { value: function PushManager() {} });
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        register: async () => registration,
        getRegistration: async () => (subscribed ? registration : undefined),
      },
    });
  });

  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await page.goto("/tr/appointments");
  const toggle = page.getByTestId("push-toggle");
  await expect(toggle).toContainText("Yeni talep gelince telefonuna bildirim gelsin");
  await toggle.getByRole("button", { name: "Bildirimleri aç" }).click();
  await expect(page.getByTestId("push-on")).toContainText("Bu cihazda bildirimler açık.");
  expect(await countPushDevices(email)).toBe(1);

  await page.getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByTestId("push-toggle")).toBeVisible();
  expect(await countPushDevices(email)).toBe(0);

  // A shared device that signs out stops receiving the business's notifications
  await page.getByTestId("push-toggle").getByRole("button", { name: "Bildirimleri aç" }).click();
  await expect(page.getByTestId("push-on")).toBeVisible();
  expect(await countPushDevices(email)).toBe(1);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page).toHaveURL(/\/tr$/);
  expect(await countPushDevices(email)).toBe(0);
});

test("a request nobody answered in time stays visible until the owner has called", async ({ page }) => {
  const email = `e2e+${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/tr/sign-up");
  await page.getByLabel("Adın").fill("Ayşe Test");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Şifre").fill("supersecret123");
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await page.getByLabel("İşletme adı").fill("Yıldız Kuaför");
  await page.getByRole("button", { name: "Devam" }).click();
  await expect(page).toHaveURL(/\/tr\/dashboard$/);

  await seedAppointmentRequest(email, { name: "Saç kesimi", priceMinor: 35000 }, -1);
  await page.goto("/tr/appointments");
  const card = page.getByTestId("appointment-pending");
  // The seeded request has no phone number: the card points to the chat instead
  const expired = card.getByTestId("appointment-expired");
  await expect(expired).toContainText("Müşteriye sohbetten yazıp yeni bir saat ayarla");
  await expect(expired.getByRole("link", { name: "Sohbeti aç" })).toBeVisible();
  // No confirming or declining a time that has passed
  await expect(card.getByRole("button", { name: "Onayla" })).toHaveCount(0);
  await card.getByRole("button", { name: "Aradım, listeden kaldır" }).click();
  await expect(card).toContainText("Listeden kaldırıldı.");
  await page.reload();
  await expect(page.getByTestId("appointment-pending")).toHaveCount(0);
});
