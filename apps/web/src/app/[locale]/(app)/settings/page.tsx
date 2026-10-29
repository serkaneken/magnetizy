import { getLocale } from "next-intl/server";
import { Suspense } from "react";
import { redirect } from "@/i18n/navigation";

export default function SettingsIndex() {
  return (
    <Suspense>
      <ToBusiness />
    </Suspense>
  );
}

async function ToBusiness() {
  return redirect({ href: "/settings/business", locale: await getLocale() });
}
