import { getDb, withSystemAccess } from "@ai-asistan/db";
import { listProspects } from "@ai-asistan/engines/founder";
import { listSelectableSectors } from "@ai-asistan/engines/onboarding";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { requireFounder } from "@/lib/session";
import { AddProspect } from "./add-prospect";
import { PlaceSearch, type SectorOption } from "./place-search";
import { ProspectList } from "./prospect-list";

export default function ProspectsPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  return (
    <Suspense>
      <Prospects searchParams={searchParams} />
    </Suspense>
  );
}

async function Prospects({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const session = await requireFounder();
  const t = await getTranslations("Admin.prospects");
  const locale = await getLocale();
  const { template } = await searchParams;

  const [groups, prospects] = await Promise.all([
    listSelectableSectors(getDb()),
    withSystemAccess("founder prospects: view pipeline", listProspects, { actorUserId: session.user.id }),
  ]);
  const sectors: SectorOption[] = groups.flatMap((g) =>
    g.sectors.map((s) => ({
      templateId: s.templateId,
      label: `${s.sector} – ${s.name}`,
      group: locale === "en" ? g.nameEn : g.nameTr,
      sector: s.sector,
    })),
  );
  // Coming from the command center's recommendation preselects its sector
  const initialTemplateId = sectors.some((s) => s.templateId === template)
    ? template!
    : sectors[0]?.templateId;

  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>
      <PlaceSearch sectors={sectors} initialTemplateId={initialTemplateId ?? ""} />
      <ProspectList
        prospects={prospects.map((p) => ({
          id: p.id,
          businessName: p.businessName,
          sector: p.sector,
          sectorTemplateId: p.sectorTemplateId,
          area: [p.district, p.city].filter(Boolean).join(", "),
          publicPhone: p.publicPhone,
          website: p.website,
          status: p.status,
        }))}
      />
      <AddProspect sectors={sectors} initialTemplateId={initialTemplateId ?? ""} />
    </div>
  );
}
