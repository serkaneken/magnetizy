"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/next-path";

export function SignUpForm() {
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
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (error) {
      setError(
        error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" || error.status === 422
          ? t("emailTaken")
          : tc("genericError"),
      );
      return;
    }
    router.push(next ?? "/onboarding/create-org");
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <FormField id="name" name="name" label={t("name")} autoComplete="name" required />
      <FormField id="email" name="email" type="email" label={t("email")} autoComplete="email" required />
      <FormField
        id="password"
        name="password"
        type="password"
        label={t("password")}
        hint={t("passwordHint")}
        autoComplete="new-password"
        minLength={8}
        required
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {t("signUpCta")}
      </Button>
      <Link
        href={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}
        className="text-center text-sm text-muted-foreground underline underline-offset-4"
      >
        {t("toSignIn")}
      </Link>
    </form>
  );
}
