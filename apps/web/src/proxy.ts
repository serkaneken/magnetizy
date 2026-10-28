import { getSessionCookie } from "better-auth/cookies";
import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

const PROTECTED = ["/dashboard", "/onboarding", "/admin"];

export function proxy(request: NextRequest) {
  // Optimistic check only (cookie presence); real authorization happens in lib/session.ts
  const [, locale, ...rest] = request.nextUrl.pathname.split("/");
  const path = `/${rest.join("/")}`;
  const isLocalized = (routing.locales as readonly string[]).includes(locale ?? "");
  if (isLocalized && PROTECTED.some((p) => path.startsWith(p)) && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL(`/${locale}/sign-in`, request.url));
  }
  return intl(request);
}

export const config = {
  // Skip API routes, Next internals and static files
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
