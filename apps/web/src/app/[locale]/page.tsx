import { useTranslations } from "next-intl";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default function HomePage() {
  const t = useTranslations("Home");
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="absolute top-4 right-4">
        <LocaleSwitcher />
      </div>
      <h1 className="max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">{t("headline")}</h1>
      <p className="max-w-md text-muted-foreground">{t("subline")}</p>
      <Link href="/sign-up" className={buttonVariants({ size: "lg" })}>
        {t("cta")}
      </Link>
      <p className="text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link href="/sign-in" className="underline underline-offset-4">
          {t("signIn")}
        </Link>
      </p>
    </main>
  );
}
