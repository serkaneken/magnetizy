# ai-asistan

A general-purpose AI business assistant for SMEs, sold with industry-specific templates.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for an architectural overview.

## Requirements

- Node.js 24 (`.nvmrc`), pnpm 10
- Docker Desktop (for local Postgres + pgvector and Redis)

## Setup

```bash
pnpm install
cp .env.example .env # for BETTER_AUTH_SECRET and ENCRYPTION_KEY: openssl rand -base64 32
docker compose up -d --wait # Postgres :5433, Redis :6379
pnpm db:setup-roles # creates the app_user / app_system / app_owner roles (once)
pnpm db:migrate # applies the schema (as app_owner)
pnpm db:import-templates # docs/AI_Hizmet_Fikirleri.xlsx -> sector_templates
pnpm dev # web: http://localhost:3000, worker
```

> Postgres intentionally runs on port **5433**, since a local Postgres may already be using 5432 on your machine.

To access the founder panel (`/tr/admin`), add your own email to the `FOUNDER_EMAILS` variable in `.env` and sign up with that address.

## Commands

| Command                                                | What it does                                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| `pnpm dev`                                             | Runs all apps in development mode                                      |
| `pnpm build`                                           | Production build                                                       |
| `pnpm lint` / `pnpm typecheck`                         | ESLint / TypeScript checks                                             |
| `pnpm test`                                            | Vitest (db tests use the `ai_asistan_test` database in Docker)         |
| `pnpm --filter @ai-asistan/web test:e2e`               | Playwright end-to-end tests                                            |
| `E2E_PORT=3000 pnpm --filter @ai-asistan/web test:e2e` | Runs the end-to-end tests against an already running `pnpm dev` server |
| `pnpm db:generate`                                     | Generates a new migration from schema changes                          |
| `pnpm db:migrate`                                      | Applies migrations                                                     |
| `pnpm db:import-templates [file.xlsx]`                 | Imports sector templates (safe to re-run)                              |
| `pnpm db:studio`                                       | Drizzle Studio                                                         |
| `pnpm format`                                          | Prettier                                                               |

## Sector templates

`pnpm db:import-templates` reads the `100 Fikir` sheet (header on row 4, data from row 5 onward) and
upserts templates by their `code` field. Only the fields that come from Excel are overwritten;
fields edited in the panel, such as `systemPrompt` and `onboardingQuestions`, are preserved.

The sector → group mapping lives in [packages/db/seed/sector-groups.ts](packages/db/seed/sector-groups.ts).
Unmatched sectors fall into the `diger` group and are listed as warnings during the import.

## Repo structure

```
apps/web                                        Next.js: panel, admin, API, webhooks
apps/worker                                     BullMQ worker: processes knowledge base sources
packages/db                                     Drizzle schema, migrations, scopedDb, Excel import
packages/shared                                 Shared constants and types
packages/ai, channels, engines, billing, widget To be filled in upcoming sprints
```
