"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";

type Status = { ok: true } | { error: string } | null;

function Message({ status, ok }: { status: Status; ok: string }) {
  if (!status) return null;
  return "ok" in status ? (
    <p role="status" className="text-sm text-brand">
      ✓ {ok}
    </p>
  ) : (
    <p role="alert" className="text-sm text-destructive">
      {status.error}
    </p>
  );
}

export function NameForm({ name }: { name: string }) {
  const t = useTranslations("Account");
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [status, setStatus] = useState<Status>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const { error } = await authClient.updateUser({ name: value.trim() });
      setStatus(error ? { error: t("error") } : { ok: true });
      if (!error) router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <FormField
        id="account-name"
        label={t("name")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        minLength={2}
        maxLength={80}
        required
      />
      <Message status={status} ok={t("saved")} />
      <Button type="submit" disabled={pending || value.trim() === name} className="justify-self-start">
        {t("save")}
      </Button>
    </form>
  );
}

export function PasswordForm() {
  const t = useTranslations("Account");
  const [status, setStatus] = useState<Status>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const next = String(form.get("new"));
    if (next !== String(form.get("confirm"))) {
      setStatus({ error: t("mismatch") });
      return;
    }
    startTransition(async () => {
      const { error } = await authClient.changePassword({
        currentPassword: String(form.get("current")),
        newPassword: next,
        // A lost phone that is still signed in loses access too
        revokeOtherSessions: true,
      });
      if (error) {
        setStatus({ error: error.status === 400 || error.status === 401 ? t("wrongPassword") : t("error") });
        return;
      }
      formEl.reset();
      setStatus({ ok: true });
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <FormField
        id="current-password"
        name="current"
        type="password"
        label={t("current")}
        autoComplete="current-password"
        required
      />
      <FormField
        id="new-password"
        name="new"
        type="password"
        label={t("new")}
        hint={t("newHint")}
        autoComplete="new-password"
        minLength={8}
        required
      />
      <FormField
        id="confirm-password"
        name="confirm"
        type="password"
        label={t("confirm")}
        autoComplete="new-password"
        required
      />
      <Message status={status} ok={t("passwordSaved")} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        {t("changePassword")}
      </Button>
    </form>
  );
}
