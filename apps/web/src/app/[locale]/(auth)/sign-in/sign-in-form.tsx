"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/next-path";

export function SignInForm({ supportWhatsapp }: { supportWhatsapp: string | null }) {
  const t = useTranslations("Auth");
  const tc = useTranslations("Common");
  const router = useRouter();
  // A demo handover link brings the owner here and back once they have an account
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const passwordReset = params.get("reset") === "1";
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (error) {
      setError(error.status === 401 ? t("invalidCredentials") : tc("genericError"));
      return;
    }
    router.push(next ?? "/dashboard");
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {passwordReset && (
        <p role="status" className="rounded-lg bg-brand/10 p-3 text-sm text-brand">
          ✓ {t("passwordReset")}
        </p>
      )}
      <FormField id="email" name="email" type="email" label={t("email")} autoComplete="email" required />
      <FormField
        id="password"
        name="password"
        type="password"
        label={t("password")}
        autoComplete="current-password"
        required
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {t("signInCta")}
      </Button>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer text-center">{t("forgot")}</summary>
        <p className="mt-2">
          {t("forgotText")}{" "}
          {supportWhatsapp && (
            <a
              href={`https://wa.me/${supportWhatsapp}?text=${encodeURIComponent(t("forgotMessage"))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground underline underline-offset-4"
            >
              {t("forgotWhatsapp")}
            </a>
          )}
        </p>
      </details>
      <Link
        href={next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up"}
        className="text-center text-sm text-muted-foreground underline underline-offset-4"
      >
        {t("toSignUp")}
      </Link>
    </form>
  );
}
