import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { requireFounder } from "@/lib/session";

export default function AdminPage() {
  return (
    <Suspense>
      <Admin />
    </Suspense>
  );
}

async function Admin() {
  await requireFounder();
  const t = await getTranslations("Admin");
  return (
    <main className="mx-auto w-full max-w-3xl p-4">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("description")}</p>
    </main>
  );
}
