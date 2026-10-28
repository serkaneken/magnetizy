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

## Çok kiracılılık

- Kiracıya ait her tabloda `organization_id NOT NULL` bulunur. Bu kural
  `packages/db/test/schema.test.ts` ile testte zorunlu kılınır; global tablolar `GLOBAL_TABLES`
  listesinde açıkça adlandırılır.
- Kiracı verisine yalnızca `scopedDb(db, orgId)` üzerinden erişilir: okuma, güncelleme ve silme
  sorgularına `organization_id` filtresi otomatik eklenir, eklemelerde alan otomatik doldurulur ve
  güncellemelerde değiştirilemez.
- Global tablolar: auth tabloları, `organizations`, `sector_groups`, `sector_templates`,
  `prospects` (kurucunun satış hunisi) ve `audit_logs` (kiracı silinse de kalır).

## Kimlik doğrulama ve roller

- Better Auth (e-posta/şifre), `organization` ve `admin` eklentileriyle kullanılır.
  Yapılandırma `apps/web/src/lib/auth.ts` dosyasındadır.
- **İşletme rolleri** (`memberships.role`): `owner` ve `staff`.
- **Platform rolü** (`users.role`): `founder`, `/admin` sayfasını açar. Kayıt sırasında
  `FOUNDER_EMAILS` listesindeki adreslere atanır.
- `src/proxy.ts` yalnızca çerez varlığına bakan iyimser bir kontrol yapar. Asıl yetki kontrolü
  sunucuda `src/lib/session.ts` içindeki DAL'dadır (`requireUser`, `requireOrganization`, `requireFounder`).
- Bir organizasyon oluşturulduğunda 7 günlük deneme süresi başlar (`trial_ends_at`).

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

- **TypeScript 6.0:** typescript-eslint henüz TS 7'yi desteklemiyor (`<6.1`).
- **Better Auth şeması:** `npx auth generate` ile üretildi ve `packages/db/src/schema/auth.ts`
  dosyasına uyarlandı. Better Auth yükseltilirken yeniden üretilip farkları karşılaştırılmalıdır.
