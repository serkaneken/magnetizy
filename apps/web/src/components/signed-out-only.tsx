import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { redirect } from "@/i18n/navigation";
import { getSession } from "@/lib/session";

/** Sign-in and sign-up make no sense for someone already signed in: send them to their dashboard. */
export async function SignedOutOnly({ children }: { children: ReactNode }) {
  if (await getSession()) return redirect({ href: "/dashboard", locale: await getLocale() });
  return children;
}
