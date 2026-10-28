# ai-asistan

KOBİ'ler için sektör şablonlarıyla satılan, genel amaçlı AI işletme asistanı.
Mimari özet için [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), kod kuralları için [CLAUDE.md](CLAUDE.md).

## Gereksinimler

- Node.js 24 (`.nvmrc`), pnpm 10
- Docker Desktop (yerel Postgres + pgvector ve Redis için)

## Kurulum

```bash
pnpm install
cp .env.example .env            # BETTER_AUTH_SECRET ve ENCRYPTION_KEY için: openssl rand -base64 32
docker compose up -d --wait     # Postgres :5433, Redis :6379
pnpm db:setup-roles             # app_user / app_system / app_owner rollerini oluşturur (bir kez)
pnpm db:migrate                 # şemayı uygular (app_owner ile)
pnpm db:import-templates        # docs/AI_Hizmet_Fikirleri.xlsx -> sector_templates
pnpm dev                        # web: http://localhost:3000, worker
```

> Postgres bilerek **5433** portunda çalışır; makinede yerel bir Postgres 5432'yi kullanıyor olabilir.

Kurucu paneli (`/tr/admin`) için kendi e-postanı `.env` içinde `FOUNDER_EMAILS` değişkenine yaz ve o adresle kayıt ol.

## Komutlar

| Komut                                                  | Ne yapar                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| `pnpm dev`                                             | Tüm uygulamaları geliştirme modunda çalıştırır                           |
| `pnpm build`                                           | Üretim derlemesi                                                         |
| `pnpm lint` / `pnpm typecheck`                         | ESLint / TypeScript kontrolü                                             |
| `pnpm test`                                            | Vitest (db testleri Docker'daki `ai_asistan_test` veritabanını kullanır) |
| `pnpm --filter @ai-asistan/web test:e2e`               | Playwright uçtan uca testleri                                            |
| `E2E_PORT=3000 pnpm --filter @ai-asistan/web test:e2e` | Uçtan uca testleri açık olan `pnpm dev` sunucusuna karşı çalıştırır      |
| `pnpm db:generate`                                     | Şema değişikliğinden yeni migration üretir                               |
| `pnpm db:migrate`                                      | Migration'ları uygular                                                   |
| `pnpm db:import-templates [dosya.xlsx]`                | Sektör şablonlarını içe aktarır (tekrar çalıştırmak güvenli)             |
| `pnpm db:studio`                                       | Drizzle Studio                                                           |
| `pnpm format`                                          | Prettier                                                                 |

## Sektör şablonları

`pnpm db:import-templates`, `100 Fikir` sayfasını (başlık 4. satır, veri 5. satırdan itibaren) okur ve
şablonları `code` alanına göre günceller. Yalnızca Excel'den gelen alanlar üzerine yazılır;
`systemPrompt`, `onboardingQuestions` gibi panelden düzenlenen alanlar korunur.

Sektör → grup eşleştirmesi [packages/db/seed/sector-groups.ts](packages/db/seed/sector-groups.ts) dosyasındadır.
Eşleşmeyen sektörler `diger` grubuna düşer ve import sırasında uyarı olarak listelenir.

## Repo yapısı

```
apps/web        Next.js: panel, admin, API, webhook'lar
apps/worker     BullMQ worker: bilgi bankası kaynaklarını işler
packages/db     Drizzle şeması, migration'lar, scopedDb, Excel importu
packages/shared Ortak sabitler ve tipler
packages/ai, channels, engines, billing, widget   Sonraki sprintlerde doldurulacak
```
