"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";

export function SignInForm() {
  const t = useTranslations("Auth");
  const tc = useTranslations("Common");
  const router = useRouter();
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
    router.push("/dashboard");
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
        href="/sign-up"
        className="text-center text-sm text-muted-foreground underline underline-offset-4"
      >
        {t("toSignUp")}
      </Link>
    </form>
  );
}
