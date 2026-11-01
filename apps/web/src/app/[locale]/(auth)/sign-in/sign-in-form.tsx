"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/next-path";

export function SignInForm() {
  const t = useTranslations("Auth");
  const tc = useTranslations("Common");
  const router = useRouter();
  // A demo handover link brings the owner here and back once they have an account
  const next = safeNext(useSearchParams().get("next"));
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
      <Link
        href={next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up"}
        className="text-center text-sm text-muted-foreground underline underline-offset-4"
      >
        {t("toSignUp")}
      </Link>
    </form>
  );
}
