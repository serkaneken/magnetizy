# Mimari

## Genel bakış

Tek bir yatay motor, sektöre özel **şablonlarla** satılır. Şablonlar `docs/AI_Hizmet_Fikirleri.xlsx`
dosyasından `sector_templates` tablosuna aktarılır ve 12 `sector_groups` grubuna bağlanır.

```
Kanal (WhatsApp / Instagram / web chat)
  -> apps/web webhook (idempotent, mesaj ID'si ile)
  -> kuyruk (BullMQ / Redis)
  -> apps/worker -> packages/engines (Motor 1: cevap hattı)
       -> packages/ai (LLM, RAG, guardrail'ler)
       -> packages/channels (gönderim, 24 saat kuralı, İYS/onay kontrolü)
```

## Çok kiracılılık: çift kilit

Kiracı verisi iki bağımsız kilitle korunur:

1. **Uygulama kilidi:** `withTenant(ctx, (db, tx) => …)` fonksiyonundaki `db` bir `scopedDb`'dir. Her sorguya
   `organization_id` filtresini ekler, eklemelerde bu alanı doldurur ve güncellemelerde değiştirilmesine izin vermez.
2. **Veritabanı kilidi (RLS):** Kiracıya ait her tabloda `ENABLE` ve `FORCE ROW LEVEL SECURITY` açıktır.
   `withTenant` bir transaction açar ve `set_config('app.current_org_id', …, true)` ile
   `set_config('app.location_scope', …, true)` değerlerini ayarlar. Bu ayarlar yalnızca o transaction'a
   özeldir; bağlantı havuza döndüğünde sıfırlanır. Bağlam ayarlanmamışsa sorgu satır döndürmez,
   yazma işlemi de reddedilir.

Policy'ler `migrations/0003_row_level_security.sql` dosyasındadır ve iki fonksiyona dayanır:
`app_current_org_id()` ve `app_location_allowed(location_id)`.

### Veritabanı rolleri

| Rol          | Bağlantı                     | Yetki                                                                                                                            |
| ------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `app_user`   | `DATABASE_URL` (web, worker) | Tabloların sahibi değil, BYPASSRLS yok. Global tablolarda salt okunur, `prospects` erişimi yok, `audit_logs` yalnızca ekleme     |
| `app_system` | `DATABASE_URL_SYSTEM`        | BYPASSRLS. Yalnızca `withSystemAccess(reason, fn)` kullanır; her kullanım aynı transaction içinde `audit_logs` tablosuna yazılır |
| `app_owner`  | `DATABASE_URL_MIGRATE`       | Tabloların sahibi; migration'lar ve şablon importu. FORCE nedeniyle kiracı satırlarını o da göremez                              |

Lokalde roller `pnpm db:setup-roles` ile oluşturulur. **Neon'da** aynı roller konsoldan bir kez,
production şifreleriyle oluşturulmalıdır (`CREATE ROLE app_user LOGIN …`, `CREATE ROLE app_system LOGIN BYPASSRLS …`).
Neon'un role BYPASSRLS yetkisi verip vermediği production kurulumunda doğrulanmalıdır.

### RLS dışındaki tablolar

- **Global** (salt okunur katalog ve platform verisi): `sector_groups`, `sector_templates`, `plans`,
  `prospects` ve auth tabloları.
- **Better Auth'un kiracı bağlamı olmadan okuduğu tablolar:** `memberships`, `invitations` ve `organizations`.
- **`audit_logs`:** RLS altındadır. Kiracı kendi kayıtlarını okuyup ekleyebilir; platform düzeyindeki
  kayıtlar (`organization_id` null) yalnızca sistem rolüyle görülebilir.

`packages/db/test/schema.test.ts` testi, kiracı tablolarından birinde RLS açık ve FORCE edilmiş
değilse başarısız olur.

## Şubeler (locations)

- Her organizasyon "Ana şube" ile oluşturulur. Şube seçici yalnızca 2 veya daha fazla şube varsa görünür.
- **Şubeye bağlı tablolar:**
  - Zorunlu: `channel_connections`, `conversations`, `appointments`, `leads`.
  - Opsiyonel: `catalog_items`, `knowledge_sources`, `knowledge_chunks`, `metric_events`, `trial_reports`.
    `location_id` null ise kayıt tüm organizasyon için geçerlidir; `trial_reports` için null, zincir özet raporu demektir.
  - `messages` tablosu kapsamını bağlı olduğu konuşmadan alır.
- `business_profiles` marka düzeyinde kalır. Adres, çalışma saatleri, saat dilimi ve telefon şubededir.
- **Roller:** `owner` ve `admin` tüm şubeleri görür. `location_manager` ve `staff` yalnızca
  `memberships.location_ids` içindeki şubeleri görür; bu kural RLS ile uygulanır. Bir şube silinirse
  ID'si bu dizilerden bir trigger ile çıkarılır.
- **Faturalama** şube başınadır: `plans.included_locations`, `plans.extra_location_price_minor`, `subscriptions.location_count`.

## Kimlik doğrulama ve roller

- Better Auth (e-posta/şifre), `organization` ve `admin` eklentileriyle kullanılır.
  Yapılandırma `apps/web/src/lib/auth.ts` dosyasındadır.
- **İşletme rolleri** (`memberships.role`): `owner`, `admin`, `location_manager`, `staff`.
- **Platform rolü** (`users.role`): `founder`, `/admin` sayfasını açar. Kayıt sırasında
  `FOUNDER_EMAILS` listesindeki adreslere atanır.
- `src/proxy.ts` yalnızca çerez varlığına bakan iyimser bir kontrol yapar. Asıl yetki kontrolü
  sunucuda `src/lib/session.ts` içindeki DAL'dadır (`requireUser`, `requireOrganization`, `requireFounder`).
- Bir organizasyon oluşturulduğunda 7 günlük deneme süresi başlar (`trial_ends_at`) ve "Ana şube" açılır.
- `requireOrganization()` oturumdan `TenantContext` üretir: organizasyon ve rolden türetilen şube kapsamı.

## Onboarding sihirbazı

- Adımlar sırasıyla: sektör → işletme bilgileri → bilgi bankası → kanal → test sohbeti
  (`packages/engines/src/onboarding/steps.ts`). İlerleme ayrı bir alanda tutulmaz, veriden türetilir
  (`getOnboardingProgress`). Dashboard her zaman yalnızca ilk eksik adımı gösterir; ileri adımlar açılamaz.
- Yalnızca `owner` ve `admin` sihirbazı açabilir (`requireOrganizationManager`).
- Kurulum bittikten sonra sihirbaz kapanır: `/onboarding/*` sayfaları ilgili `/settings/*` sayfasına yönlendirir
  (`SETTINGS_PATHS`). Ayarlar aynı formları `mode="settings"` ile kullanır; kayıt sonrası sayfada kalınır ve
  "Kaydedildi" gösterilir. Veriler her iki yerde de `lib/setup-data.ts` ile yüklenir.
- Seçilebilen şablonlar şimdilik yalnızca Motor 1'inkiler (26 şablon).
- İşletme bilgileri adımı adres, telefon ve çalışma saatlerini birincil şubeye ("Ana şube"), üslubu
  `business_profiles` tablosuna, hizmetleri de organizasyon geneli `catalog_items` olarak yazar.
  Bu form organizasyon genelindeki kataloğun tamamını düzenlediği için kayıtta katalog baştan yazılır.
- Fiyatlar Türkçe ya da İngilizce yazımla girilebilir (`1.250,50`, `1250.50`). Fiyatı boş olan hizmet
  için asistan fiyat sorusunu insana aktarır.
- Server Action'lar dili rotadan okuyamadığı için (`next/root-params`) dili istemciden argüman olarak alır
  ve zod ile doğrular.

## Bilgi bankası

- Kaynak türleri: web sitesi adresi, düz metin, PDF. PDF yüklenirken metne çevrilir; dosyanın kendisi saklanmaz.
  Çıkarılan metin `knowledge_sources.content` alanında tutulur, böylece kaynak yeniden indirilmeden
  tekrar işlenebilir.
- Akış: web uygulaması kaynağı `pending` olarak kaydeder, transaction kapandıktan sonra `knowledge-ingest`
  kuyruğuna iş ekler. Worker sayfayı çeker, metni parçalara böler (`chunkText`), embedding üretir ve
  parçaları yazar. Okuma, dış çağrılar ve yazma ayrı adımlardır; hiçbir HTTP çağrısı `withTenant` içinde yapılmaz.
- **SSRF koruması** (`safe-fetch.ts`): yalnızca 80/443 portlu http(s) adresleri kabul edilir. Her bağlantıda
  DNS sonucu kontrol edilir (iç ağ, loopback, link-local/bulut metadata adresleri reddedilir); yönlendirmeler
  tek tek izlenip her adım yeniden doğrulanır. Sayfa boyutu 2 MB ile sınırlıdır.
- **Embedding sağlayıcısı:** `VOYAGE_API_KEY` varsa Voyage AI kullanılır. Yoksa geliştirme ortamında
  dışarıya veri göndermeyen, kelime eşleşmesine dayalı yerel bir yedek (`local-hashing-v2`) devreye girer;
  production'da anahtar yoksa uygulama hata verir. Her parça hangi modelle üretildiğini `metadata.embeddingModel`
  alanında saklar ve arama yalnızca güncel modelin parçalarını karşılaştırır. Model değişirse kaynaklar yeniden
  işlenmelidir.
- Arama, modele özgü bir benzerlik eşiğinin (`minRelevance`) altındaki parçaları döndürmez. Hiçbir parça
  eşiği geçmezse asistan soruyu insana aktaracaktır. Voyage eşiği (0.3) şimdilik tahmindir; değerlendirme
  setiyle ayarlanacaktır.
- Uçtan uca testler worker'ı kendisi başlatır (`e2e/global-setup.ts`).

## Kurucu komuta merkezi (`/admin`)

- Yalnızca platform rolü `founder` olan kullanıcı açabilir. Her sayfa ve her Server Action `requireFounder()`
  ile kontrol edilir; layout yalnızca menüdür. Founder rolü kayıt anında `FOUNDER_EMAILS` listesinden verilir.
- Tüm okumalar kiracılar arası olduğu için `withSystemAccess` ile yapılır; her sayfa görüntüleme ve her
  işlem `audit_logs` tablosuna yazılır. `prospects` tablosuna `app_user` erişemez.
- **Saldırı Skoru** (`packages/engines/src/founder/attack-score.ts`): Bir grupta en az 5 **sonuçlanmış**
  deneme (süresi bitmiş ya da ödemiş) olana kadar skor, Excel'deki zorluk ve fiyat seviyesinden hesaplanan
  önsel tahmindir ve ekranda "veri az" etiketiyle gösterilir. Süren denemeler dönüşümü düşürmez.
  Ağırlıklar şimdilik koddadır (`DEFAULT_WEIGHTS`); panelden değiştirme sonraki adımdır.
- En üstteki tek öneri kurala dayalıdır; LLM ile yazılan gerekçe Anthropic anahtarı gelince eklenecektir.
- **Hedef müşteriler:** Google Places API (New) ile sektör + bölge araması (`GOOGLE_MAPS_API_KEY`).
  Google kuralı gereği yalnızca `google_place_id` kalıcı saklanır. İşletme adı ve herkese açık iletişim
  bilgisi kurucunun satış notu olarak tutulur; kişisel veri tutulmaz. Google Maps kazıma (scraping) yapılmaz.
- **Türkiye'den başlayıp global:** Arayüz TR/EN, yurt dışı ödemesi Paddle, veri AB'de. Türkiye'ye bağlı kalan
  yerler (varsayılan para birimi TRY, KVKK/İYS, iyzico, Google aramasında `regionCode: "TR"`) yeni ülke
  açılırken ülke ayarına dönüştürülecek.
- **Ziyaret öncesi analiz** (`packages/engines/src/founder/assessment.ts`): Kurala dayalıdır; karttaki her iddia
  kurucunun gösterebileceği bir kanıta dayanır.
  - Web sitesi taraması (SSRF korumalı çekiciyle): WhatsApp butonu, sohbet kutusu, online randevu, fiyat,
    çalışma saatleri, mobil uyum, https.
  - Gizli müşteri testi: kanal, gönderme ve cevap zamanı. 30 dakikadan uzun ya da hiç gelmeyen cevap en ağır eksiktir.
  - Eksikler ağırlığa göre sıralanır; açılış cümlesi en güçlü kanıttan seçilir (cevapsız mesaj > site yok >
    anlık kanal yok > sektörün genel derdi). Havuç Excel'deki "1 haftalık havuç" ve metriktir. Sorular,
    itiraz cevapları ve kapanış mesaj dosyalarındadır.
- **Satış demosu** (`packages/engines/src/founder/demo.ts`): Kurucu, ziyaret kartından hedef müşteri için
  gerçek ama `organizations.is_demo = true` işaretli, üyesiz bir işletme oluşturur: işletme adı, marka rengi,
  sektör şablonu, örnek hizmet ve fiyatlar. Hazır işletme sayfası ve cevap hattı aynen çalışır. Demolar komuta
  merkezi metriklerine girmez. Yeniden oluşturmak eski demoyu siler (link değişir). Marka rengi, bir logo ya da
  Instagram ekran görüntüsünden **tarayıcıda** çıkarılır (`lib/palette.ts`); görsel sunucuya gönderilmez.
  Instagram'dan otomatik veri çekilmez (kullanım şartları).
- **Ziyaret kartı:** Metnin tamamı `sector_templates` verisinden gelir. Gizli müşteri testi sorusu sektör
  grubuna göre mesaj dosyalarındadır.

## Cevap hattı (Motor 1)

`packages/engines/src/messaging/reply.ts` → `replyToCustomer()`, her müşteri mesajı için:

1. Mesajdaki kart numarası, TC kimlik numarası ve IBAN maskelenir (`maskPii`). Model ve veritabanı yalnızca
   maskelenmiş metni görür.
2. Mesaj embed edilir (transaction dışında). Ardından kısa bir `withTenant` içinde işletme bilgileri
   (şube adresi, saatleri, saat dilimi, katalog) ve bilgi bankası araması okunur.
3. Sistem promptu kurulur. İşletme verisi `<business_data>`, bilgi bankası `<knowledge>` etiketleri içinde
   **veri** olarak verilir; içlerindeki talimatlar uygulanmaz (prompt injection koruması). Şube yerel saati
   ve "şu an açık mı" bilgisi hesaplanıp verilir; model bunu tahmin etmez.
4. Model (`LLM_FAST_MODEL`) yapılandırılmış çıktı döndürür: `{ reply, intent, confidence, needsHuman,
handoffReason, sourceIds }`. API çıktıyı şemaya zorlar, zod ile bizim tarafta yeniden doğrulanır.
5. Güvenlik kontrolleri, bu sırayla:
   - Cevaptaki her fiyat katalogdaki bir fiyatla birebir eşleşmezse cevap **gönderilmez** (`unverified_price`).
   - Model insana aktarma istediyse aktarılır (`model_requested`).
   - `confidence`, işletmenin eşiğinin altındaysa (varsayılan 0.7) aktarılır (`low_confidence`).
   - Model hatası, ret, geçersiz çıktı ya da anahtar/kredi yokluğu durumunda çökmez; müşteriye kibar bir
     "işletmeye soruyorum" mesajı gider ve sebep kaydedilir.
6. Randevu henüz alınamaz (Sprint 2); model tercih edilen zamanı sorup konuşmayı insana aktarır.

**Test sohbeti** (sihirbaz 4. adım, kanal bağlamadan önce): Gerçek bir webchat konuşması gibi saklanır ama
`conversations.is_test = true` olduğu için gelen kutusu, metrikler ve raporlar dışında kalır.

Claude çağrıları resmi `@anthropic-ai/sdk` ile yapılır (planda Vercel AI SDK geçiyordu). Sağlayıcıdan
bağımsızlık `packages/ai` içindeki `ReplyModel` arayüzüyle sağlanır.

## Web sohbet ve işletme sayfası

- Her şubenin bir `webchat` kanal bağlantısı olur. `external_id`, 24 karakterlik tahmin edilemez bir
  anahtardır (`newWebchatKey`). Hem yönlendirme hem de herkese açık adres bu anahtarla yapılır.
- **Hazır işletme sayfası** `/[locale]/c/[key]`: Sitesi olmayan işletmeler için ad, adres (yol tarifi),
  telefon, çalışma saatleri, hizmetler ve fiyatlar ile sohbet bir arada. Veriler asistanın kullandığı
  yapılandırılmış verinin aynısıdır.
- **Widget** `public/widget.js`: Sitelere tek satırla eklenir. Sohbet `?embed=1` ile aynı sayfayı bir iframe
  içinde açar; böylece işletmenin sitesi sohbeti, sohbet de siteyi etkileyemez.
- **Yönlendirme:** Ziyaretçinin oturumu yoktur. `resolveChannelRoute("webchat", key)`, `channel_route_lookup`
  policy'si sayesinde yalnızca o tek bağlantı satırını görür. Tenant bağlamı (`tenantForRoute`) bu
  veritabanı sonucundan ve yalnızca o şubeyle sınırlı olarak kurulur.
- **Ziyaretçi kimliği:** Tarayıcıda tutulan rastgele bir kimlik (`localStorage`); kişisel veri yoktur.
- **Kötüye kullanım sınırı** (Redis): ziyaretçi başına 10 dakikada 20, IP başına saatte 60, işletme başına
  saatte 300 mesaj.
- **İnsana devir:** Bir konuşma işletmeye aktarıldığında (`handled_by = human`) asistan o konuşmada susar;
  müşterinin sonraki mesajları gelen kutusunda bekler.
- Bilinmeyen anahtar Next'in "not found" sayfasını gösterir. İçerik akışla geldiği için HTTP kodu 200'dür;
  sayfa `noindex` taşır.

## WhatsApp (Cloud API)

- **Bağlama:** İşletme Ayarlar → Kanallar'da telefon numarası kimliğini (phone number ID) ve erişim anahtarını girer.
  Kaydetmeden önce Meta'ya sorulur (`checkWhatsAppNumber`); yanlış bilgi "bağlandı" görünmez. Anahtar AES-256-GCM ile
  şifreli saklanır (`@ai-asistan/shared/crypto`, `ENCRYPTION_KEY`). Bir numara yalnızca bir işletmeye bağlanabilir.
- **Gelen mesaj:** `POST /api/webhooks/whatsapp` imzayı (`X-Hub-Signature-256`, `META_APP_SECRET`) ham gövde üzerinden
  doğrular, mesajları `whatsapp-webhooks` kuyruğuna ekler ve hemen 200 döner. Worker numaradan işletmeyi
  `resolveChannelRoute` ile bulur ve web sohbetiyle aynı hattı (`handleInbound`) çalıştırır.
- **Tek işlem:** Meta aynı mesajı birden çok kez gönderebilir; mesaj kimliği (`external_message_id`) zaten varsa atlanır.
- **Müşteri:** Telefon numarası şifreli saklanır, anahtarlı hash (`phone_hash`) ile aranır. Her müşterinin şubede tek
  konuşması vardır.
- **Fotoğraf, ses kaydı vb.:** Asistan tahmin etmez; "yalnızca yazılı mesajları okuyabiliyorum" der ve konuşmayı
  işletmeye aktarır (`unsupported_message`).
- **Gönderim:** Cevap transaction dışında gönderilir, sonra `sent`/`failed` yazılır. Meta'ya ulaşılamazsa iş yeniden
  denenir; reddedilen mesaj tekrar denenmez. Teslim/okundu bilgileri durumu yalnızca ileri taşır.
- **24 saat kuralı:** Müşterinin son mesajından 24 saat sonra serbest mesaj gönderilemez. Gelen kutusu bu durumda
  personelin cevabını kaydetmeden reddeder ve nedenini söyler. Şablon mesajlar (hatırlatma, geri kazanma) sonraki iştir.
- Worker WhatsApp kuyruğunu tek tek işler (concurrency 1), böylece aynı müşterinin art arda mesajları yarışmaz.
  Hacim artınca konuşma başına sıralı, genel olarak paralel işlemeye geçilecek.

## Gelen kutusu ve ölçüm olayları

- **Durumlar:** `waiting` (asistan aktardı, `status = pending_human`), `mine` (personel devraldı, `handled_by = human`),
  `assistant` (asistan cevaplıyor), `closed`. Liste bekleyenlerle başlar; en uzun bekleyen en üsttedir. Önizleme,
  müşterinin son mesajıdır.
- Personelin cevap yazması konuşmayı devralmaktır: asistan o konuşmada susar. "Asistana geri ver" ile asistan bir
  sonraki müşteri mesajından itibaren yine cevaplar; personelin cevapları modele işletmenin kendi cevapları olarak gider.
- Müşteri tarafında personel cevabı işletmenin sesiyle görünür. Web sohbeti, açık ve görünür sekmede 5 saniyede bir
  yeni mesajları çeker.
- **Müşteri başına tek konuşma akışı** (WhatsApp mantığı): Kapatılan konuşmaya bir `system` işaret mesajı eklenir;
  müşteri geçmişi ve "Konuşma sonlandı" ayracını görmeye devam eder. Müşteri tekrar yazarsa aynı konuşma yeniden açılır
  (asistan cevaplar), gelen kutusunda yeni bir konuşma oluşmaz. İşaret mesajları modele gönderilmez.
- Dashboard'daki tek aksiyon: bekleyen müşteri varsa kurulum adımından önce o gösterilir.
- Gelen kutusunu tüm üyeler kullanır; şube personeli RLS sayesinde yalnızca kendi şubelerini görür.
- **Ölçüm olayları** (`metric_events`, `packages/engines/src/metrics/events.ts`): `message_received`, `ai_replied`,
  `handed_off`, `staff_replied`, `conversation_taken_over`, `conversation_returned_to_ai`. Her olay, şubenin kendi saat
  dilimi ve çalışma saatlerine göre `is_after_hours` taşır. Test sohbetleri olay üretmez. Deneme raporları ve "Sonuçlarım"
  ekranı yalnızca bu olaylardan hesaplanacaktır.

## Satış: randevu, ek hizmet, takip

- **Randevu talebi** (`packages/engines/src/messaging/booking.ts`): Model, müşteri hizmeti, gün-saati ve adını
  (web sohbetinde telefonunu da) verdiğinde `booking` alanını doldurur. Model önerir, kod karar verir: hizmetler
  katalogda olmalı, saat gelecekte, en fazla 90 gün sonra ve şubenin açık olduğu bir saatte olmalı. Saat şubenin saat
  diliminde okunur. Geçmeyen talep `booking_unclear` nedeniyle insana aktarılır; müşteriye kaydedilmeyen bir talep için
  "aldım" denmez. Geçen talep `appointments` tablosuna `pending` olarak yazılır; aynı konuşmadaki yeni saat açık talebi
  günceller. Asistan takvimi görmediği için hiçbir zaman "onaylandı" demez.
- **Onay** (`appointments.ts`): İşletme Randevular ekranında tek tıkla onaylar veya "o saat dolu" der; müşteriye yazdığı
  kanaldan mesaj gider. WhatsApp'ta 24 saat geçtiyse karar yine kaydedilir ve ekran "telefonla haber ver" der. Panelin
  tek aksiyonu sırası: onay bekleyen randevu, sonra cevap bekleyen müşteri, sonra kurulum adımı.
- Onay ve ret tek bir koşullu UPDATE'tir (yalnızca `pending` olan güncellenir): iki kişi aynı anda tıklarsa müşteriye
  tek mesaj gider, satış bir kez sayılır.
- Saati geçmiş ve cevaplanmamış talepler listeden düşmez; "saati geçti, müşteriyi ara" diye işaretlenir, onay/ret kapalıdır
  ve yalnızca mesajsız "listeden kaldır" vardır.
- Onaylı randevusu olan müşterinin yeni talebi kartta "saat değişikliği olabilir" diye gösterilir; onaylanınca aynı
  sohbetteki eski gelecek randevu iptal edilir.
- Randevu linki olan işletmede takip mesajı da o linki gönderir.
- Çıkış yapılan cihazın web push aboneliği silinir: ortak bir cihaz çıkıştan sonra müşteri bildirimi göstermez.
- **Ek hizmet:** Katalogdaki her hizmete bir "birlikte öner" hizmeti bağlanabilir (`catalog_items.upsell_item_id`).
  Asistan bunu bir kez, liste fiyatıyla önerir; müşteri kabul ederse randevuya eklenir.
- **Takip mesajı** (`follow-ups.ts`): Son asistan cevabının amacı fiyat veya randevu olan, randevu talebi olmayan ve
  asistanın yürüttüğü konuşmalara, müşterinin son mesajından 2-20 saat sonra, şubenin saatiyle 09:00-21:00 arasında bir
  kez sabit bir hatırlatma gider. 24 saat içinde kaldığı için WhatsApp şablonu gerekmez. Worker 15 dakikada bir
  `withSystemAccess` ile adayları bulur, her birini kendi kiracı bağlamında tekrar kontrol edip yazar. İşletme
  ayarlardan kapatabilir (`business_profiles.follow_up_enabled`).
- **Ölçüm:** `appointment_requested` (değer: liste fiyatları toplamı), `appointment_confirmed`, `appointment_declined`,
  `follow_up_sent`. Sonuçlarım'daki "onaylananların değeri" gerçek liste fiyatlarının toplamıdır, tahmin değildir.

## Kendi randevu programı olan işletmeler

- İşletme ayarlarda "Online randevu linki" girerse (`business_profiles.booking_url`), asistan randevu isteyen ya da fiyat
  soran müşteriye talep toplamak yerine bu linki aynen gönderir. Model yine de randevu bilgisi döndürse kod bunu yok
  sayar; bu işletmelerde `appointments` talebi oluşmaz.
- Link yalnızca paylaşılır, sunucu tarafından hiç çekilmez. Bu yüzden doğrulama tarayıcıda da çalışan hafif bir
  kontroldür: https, gerçek bir alan adı; IP, localhost ve kullanıcı adı içeren adresler reddedilir. "salonum.com/x"
  yazılırsa https eklenir.
- Ölçüm: cevap linki içeriyorsa `booking_link_sent` olayı yazılır; Sonuçlarım'da konuşma başına bir kez sayılır.
- Saha: web sitesi taramasında online randevu sinyali varsa ziyaret kartının itiraz listesi "Bizim zaten randevu
  programımız var" cevabıyla başlar. Demo oluşturucuda da isteğe bağlı randevu linki vardır.

## Hesap ve şifre

- Her üye **Hesabım** sayfasından adını ve şifresini değiştirir; şifre değişince diğer cihazlardaki oturumlar kapanır.
- E-posta servisi henüz yok. Şifresini unutan müşteri giriş ekranındaki "Şifremi unuttum" ile kurucuya WhatsApp'tan
  yazar; kurucu komuta merkezindeki müşteri listesinden "Şifre linki" üretir (`founder/password-reset.ts`). Link 24 saat
  geçerli ve tek kullanımlıktır; yeni link eskisini geçersiz kılar; veritabanında yalnızca anahtarlı hash'i durur.
- `password_resets` tablosu kullanıcı düzeyindedir (kiracı verisi değil). `app_user` bu tabloya hiç erişemez
  (migration 0017); her işlem `withSystemAccess` ile gerekçesiyle denetim kaydına yazılır.
- Şifre, kimlik kütüphanesinin kendi hash yöntemiyle ayarlanır (`apps/web/src/lib/password.ts`) ve kullanıcının tüm
  oturumları kapatılır. Linki harcamak ve şifreyi ayarlamak aynı transaction'dadır: ayarlama başarısız olursa link
  geçerli kalır.

## Demoyu müşteriye devretme

- Kurucu ziyaret kartında demo hazırsa "Devir linki oluştur" der (`packages/engines/src/founder/handover.ts`). Link
  `/claim/<anahtar>` şeklindedir; 7 gün geçerli ve tek kullanımlıktır. Veritabanında anahtarın kendisi değil, anahtarlı
  hash'i (`prospects.handover_token_hash`) tutulur. Yeni link eskisini geçersiz kılar. Link QR kod olarak da gösterilir:
  sahip kendi telefonuyla okutur ya da link WhatsApp'tan gönderilir.
- Sahip linki açar, kayıt olur (kayıt ve giriş formları `?next=` ile yalnızca claim linklerine geri döner) ve
  "Asistanımı hesabıma al" der. Anahtar tek bir UPDATE ile harcanır; aynı anda iki kişi aynı linki kullanamaz.
- Devralınca: sahip `owner` olur, organizasyon artık demo değildir, deneme ve 3./7. gün raporları o andan başlar
  (`created_at`, `trial_ends_at`), ziyaretteki deneme sohbetleri test sohbeti olarak işaretlenir ve ölçüm olayları
  silinir; gelen kutusu ve Sonuçlarım sıfırdan başlar. Hedef "denemede" durumuna geçer ve müşterinin hesabına bağlanır.
- Kurucu ve sahip tarafındaki işlemler `withSystemAccess` ile ve gerekçesiyle denetim kaydına yazılır.

## İşletmeye anlık bildirim (web push)

- Yeni randevu talebi, insana aktarılan müşteri ve devralınmış sohbete gelen müşteri mesajı, işletmenin cihazlarına
  web push bildirimi olarak gider (`packages/engines/src/notifications/push.ts`). Dış servis hesabı gerekmez: VAPID
  anahtarları (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) her mesajı imzalar, tarayıcı üreticisi iletir.
- Bildirim yalnızca o şubeyi görebilen üyelere gider: sahip ve yöneticiler hepsine, şube personeli kendi şubesine.
- Bildirim, müşteriye cevap yazıldıktan ve transaction kapandıktan sonra gönderilir; hata loglanır, sohbet asla bozulmaz.
  Tarayıcının düşürdüğü abonelikler (404/410) silinir. Anahtarlar tanımlı değilse bildirim sessizce atlanır.
- Cihazlar `push_subscriptions` tablosunda (RLS) tutulur. Panelde Randevular ve Gelen kutusu ekranlarında "Bildirimleri
  aç" kutusu vardır. iPhone'da web push yalnızca ana ekrana eklenmiş uygulamada çalışır; `app/manifest.ts` ve ikonlar
  bunun içindir, kutu da iPhone'da bunu anlatır.
- Meta onayı gelince aynı bildirimler WhatsApp şablonuyla da gönderilecek.

## Fiyatı bilinmeyen hizmetler

- Hizmet fiyatı tek fiyat ya da aralık olarak girilir ("350-600"). Aralık, asistan tarafından olduğu gibi söylenir;
  fiyat korumasında iki uç da geçerli fiyattır, aradaki uydurma rakamlar engellenir.
- Fiyatı listede olmayan bir hizmet sorulursa asistan tahmin vermez, "başlangıç fiyatı" söylemez; işletmenin
  netleştireceğini söyler ve yine randevu ya da ön görüşme teklif eder. Konuşma insana aktarılmaz, müşteri ilerler.
  Eksik bilgi `missingInfo` olarak kaydedilir ve "Asistanın bilemediği sorular" listesine düşer.

## Pazartesi özeti

- Her işletmeye, kendi saat dilimiyle pazartesi 09:00'dan sonra, geçen haftanın (pazartesi 00:00 - pazartesi 00:00)
  özeti telefon bildirimi olarak gider (`packages/engines/src/metrics/weekly-summary.ts`). Worker 15 dakikada bir
  kontrol eder; adaylar `withSystemAccess` ile bulunur, her işletmenin özeti kendi kiracı bağlamında hesaplanır.
- İçerik yalnızca kayıtlı olaylardan: yazan, cevap alan, mesai dışı yakalanan, randevu talebi, onaylananların TL değeri,
  randevu linkine giden, hatırlatmadan sonra randevu, fiyat sorup susan ("sessizler"), bir önceki haftayla fark ve en çok
  sorulan bilinmeyen soru.
- **Tek aksiyon**, öncelik sırasıyla: onay bekleyen randevu, cevap bekleyen müşteri, bilinmeyen soru, sessizler; kimse
  yazmadıysa "sayfanı paylaş".
- Özet `weekly_summaries` tablosunda (RLS) dondurulur: hafta başına tek satır (benzersiz kısıt), bildirim bir kez gider ve
  rakamlar sonradan değişmez. Bu hafta açılan işletmeye özet gitmez.
- Bildirim şube belirtmeden gider, yalnızca sahip ve yöneticilere ulaşır. `/summary` sayfası son dondurulmuş haftayı,
  henüz yoksa son 7 günü gösterir. "Telefonuma şimdi gönder" sahada göstermek içindir; cihazda bildirim açık değilse bunu söyler.

## Uyuyan müşteri raporu

- Yıllardır kendi programını kullanan işletmeler için: programdan alınan Excel/CSV müşteri listesinden kimin gelmeyi
  bıraktığı ve bunun TL karşılığı (`packages/engines/src/growth/sleeping.ts`, saf fonksiyonlar).
- **Dosya sunucuya gitmez.** Rapor tarayıcıda hesaplanır (`apps/web/src/components/sleeping-report.tsx`); hiçbir yere
  yüklenmez ve kaydedilmez. Tarayıcı testi, dosya seçildikten sonra hiçbir GET dışı isteğin gitmediğini doğrular.
  Ziyarette başkasının müşteri listesini almak KVKK açısından ağır olduğu için bilinçli bir karardır.
- Excel okuma: `read-excel-file` (bilinen açıkları olan npm SheetJS sürümü yerine), yalnızca dosya seçilince yüklenir.
  Türkçe Excel'in noktalı virgüllü CSV'si ve BOM işareti desteklenir. Sütunlar başlıktan tahmin edilir ("Adı Soyadı",
  "GSM", "Son İşlem Tarihi", "Hayvan Adı"...), kullanıcı düzeltebilir.
- Sektör ritmi: kuaför 45/120, veteriner ve klinik 180/365, spor salonu 21/60, restoran 45/120 gün ("uyuyor"/"kaybolmuş").
  Ortalama sepet listedeki harcama ÷ ziyaret sayısından, yoksa tipik harcamadan, yoksa sahibin yazdığından gelir.
  "Bir kez gelseler ≈ X TL" formülüyle gösterilir; tahmin değildir.
- Öncelik listesinde telefonun yalnızca son 4 hanesi görünür (rapor ziyarette başkasının ekranında açılabilir).
- İşletme: Sonuçlarım → Geri getirme → `/win-back`. Kurucu: komuta merkezi → `/admin/sleeping` (ziyaret kartının
  Hazırlık sekmesinden sektörüyle açılır).

## Sonuçlarım ve deneme raporları

- `packages/engines/src/metrics/results.ts` sonuçları **yalnızca** `metric_events` olaylarından hesaplar: yazan müşteri,
  cevap alan, mesai dışında cevap alan, asistanın kendi cevapladığı, işletmeye aktarılan, hâlâ bekleyen ve personelin
  medyan dönüş süresi. Müşteri, ilk mesajının düştüğü döneme sayılır.
- **Potansiyel değer** tek tahmindir ve ekranda formülüyle gösterilir: mesai dışında cevap alan müşteri × fiyat
  listesinin ortalaması. Fiyat yoksa gösterilmez; dönüşüm oranı uydurulmaz.
- **Deneme raporları** (`report.ts`): Denemenin 3. ve 7. gününde o güne kadarki sayılar `trial_reports` tablosuna
  dondurulur ve bir daha değişmez. İki ve daha fazla şubesi olan işletmede ilk satır: "En iyi şube X, en çok müşteri
  kaçıran şube Y." 7. gün raporundaki "Devam etmek istiyorum" butonu, ödeme altyapısı gelene kadar kurucunun
  WhatsApp'ına (`CONTACT_WHATSAPP`) hazır bir mesajla gider.
- **Bulunma havucu: Google profil kontrolü** (`packages/engines/src/growth/google-profile.ts`). Places API (New) ile
  işletmenin puanı, yorum sayısı, fotoğraf sayısı (en fazla 10 döner), çalışma saati ve web sitesi bilgisi ile aynı
  sektör ve bölgedeki en fazla 5 rakip alınır. API, işletme sahibinin yorumlara cevap verip vermediğini vermediği
  için "cevapsız yorum" iddiası yapılmaz. Kalıcı olarak yalnızca yer kimliği saklanır; anlık görüntü (`google_profile`)
  30 günden eskiyse gösterilmez. İşletme kaydını Ayarlar → Google kaydı'ndan bağlar; kurucu ziyaret kartından kontrol
  eder ve rakiplerden geride kalma, açılış cümlesinde gizli müşteri kanıtından sonra gelir.
- Ekran üç başlık altında büyür: **Yakalama** (şu an), **Bulunma** (Google profili, yorumlar, rakipler) ve
  **Geri getirme** (hatırlatma, geri kazanma). Her yeni havuç sonucunu buraya yazar.
- İşletmenin **aylık hedefi** (`business_profiles.monthly_goal`), son 30 günde cevap alan müşterilerle karşılaştırılır.

## Web (Next.js 16)

- Next.js 16'da `middleware.ts` dosyasının adı `proxy.ts` oldu. Cache Components açık; oturum okuyan
  her bileşen `<Suspense>` içinde yer alır.
- i18n için next-intl kullanılır. Rotalar `/[locale]/...` biçimindedir (`tr` varsayılan, `en`).
  Dil değeri `next/root-params` ile okunur.
- UI: Tailwind v4 ve shadcn/ui (Base UI).

## Veri

- PostgreSQL ve pgvector kullanılır. `knowledge_chunks.embedding` alanı `vector(1024)` tipindedir
  ve HNSW (cosine) indeksi vardır. Boyut `EMBEDDING_DIMENSIONS` sabitinden gelir; değiştirmek
  yeni bir migration ve tüm verinin yeniden embed edilmesi demektir.
- Embedding sağlayıcısı Voyage AI'dır (`EMBEDDING_MODEL`); LLM sağlayıcısı Anthropic'tir
  (`LLM_FAST_MODEL`, `LLM_SMART_MODEL`).
- Fiyatlar kuruş/cent cinsinden tam sayı (`*_minor`) olarak saklanır. Bot fiyatı yalnızca
  `catalog_items` tablosundan söyler.
- Kişi tanımlayıcıları arama için hash'lenerek, geri mesaj gönderebilmek için AES-GCM ile şifrelenerek
  saklanır (`*_hash`, `*_encrypted`).

## Bilinçli sürüm kararları

- **`@opentelemetry/api` sabitlemesi:** Claude SDK'sı bu paketi getiriyor; `drizzle-orm` da onu isteğe bağlı
  peer olarak kullanıyor. Bazı paketler görüp bazıları görmezse pnpm iki ayrı `drizzle-orm` kopyası kurar
  ve tipler uyuşmaz. Bu yüzden `drizzle-orm` kullanan her pakette (`db`, `engines`, `web`) aynı sürümle
  bağımlılık olarak durur.

- **TypeScript 6.0:** typescript-eslint henüz TS 7'yi desteklemiyor (`<6.1`).
- **Better Auth şeması:** `npx auth generate` ile üretildi ve `packages/db/src/schema/auth.ts`
  dosyasına uyarlandı. Better Auth yükseltilirken yeniden üretilip farkları karşılaştırılmalıdır.
