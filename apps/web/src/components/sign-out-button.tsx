"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOutButton({ label, stay = false }: { label?: string; stay?: boolean }) {
  const t = useTranslations("Common");
  const router = useRouter();
  return (
    <Button
      variant={stay ? "outline" : "ghost"}
      size="sm"
      onClick={async () => {
        await authClient.signOut();
        // "stay": show the same page signed out (e.g. a handover link meant for someone else)
        if (stay) router.refresh();
        else router.push("/");
      }}
    >
      {label ?? t("signOut")}
    </Button>
  );
}
