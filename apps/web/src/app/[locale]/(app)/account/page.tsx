import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { NameForm, PasswordForm } from "./account-forms";

export default function AccountPage() {
  return (
    <Suspense>
      <Account />
    </Suspense>
  );
}

/** Every member's own account: name and password. */
async function Account() {
  const t = await getTranslations("Account");
  const session = await requireUser();
  return (
    <div className="grid max-w-xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("email", { email: session.user.email })}</p>
      </div>
      <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
        <h2 className="font-medium">{t("profile")}</h2>
        <NameForm name={session.user.name} />
      </section>
      <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
        <h2 className="font-medium">{t("password")}</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
