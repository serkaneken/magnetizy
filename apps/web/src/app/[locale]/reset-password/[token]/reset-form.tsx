"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { resetPasswordAction, type ResetState } from "./actions";

export function ResetForm({ token }: { token: string }) {
  const t = useTranslations("Reset");
  const locale = useLocale();
  const [state, action, pending] = useActionState<ResetState, FormData>(
    resetPasswordAction.bind(null, locale, token),
    null,
  );
  return (
    <form action={action} className="grid gap-4">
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
      <FormField
        id="confirm"
        name="confirm"
        type="password"
        label={t("confirm")}
        autoComplete="new-password"
        required
      />
      {state && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {t("save")}
      </Button>
    </form>
  );
}
