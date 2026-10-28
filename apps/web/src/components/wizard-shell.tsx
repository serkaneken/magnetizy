import { ONBOARDING_STEPS, type OnboardingStep } from "@ai-asistan/engines/onboarding/steps";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";

export function WizardShell({
  step,
  title,
  description,
  children,
}: {
  step: OnboardingStep;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const t = useTranslations("Wizard");
  const current = ONBOARDING_STEPS.indexOf(step) + 1;
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <Link href="/dashboard" className="underline-offset-4 hover:underline">
            ← {t("back")}
          </Link>
          <span>{t("progress", { current, total: ONBOARDING_STEPS.length })}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-primary"
            style={{ width: `${(current / ONBOARDING_STEPS.length) * 100}%` }}
          />
        </div>
      </div>
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}
