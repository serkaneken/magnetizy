"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { orgSlug } from "@/lib/slug";

export function CreateOrgForm() {
  const t = useTranslations("Onboarding");
  const tc = useTranslations("Common");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name")).trim();
    setPending(true);
    setError(null);
    // keepCurrentActiveOrganization=false makes the new org active right away
    const { error } = await authClient.organization.create({
      name,
      slug: orgSlug(name),
      keepCurrentActiveOrganization: false,
    });
    if (error) {
      setPending(false);
      setError(tc("genericError"));
      return;
    }
    // Re-render on the server so the dashboard sees the new organization on the first click
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <FormField
        id="name"
        name="name"
        label={t("orgName")}
        placeholder={t("orgNamePlaceholder")}
        required
        maxLength={80}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {t("continue")}
      </Button>
    </form>
  );
}
