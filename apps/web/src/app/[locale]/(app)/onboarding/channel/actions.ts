"use server";

import { withTenant } from "@ai-asistan/db";
import { ensureWebchatConnection } from "@ai-asistan/engines/messaging";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

/** Creates (or returns) the primary location's web chat; returns its public key. */
export async function createWebchatAction(rawLocale: string): Promise<string | null> {
  const { tenant } = await requireOrganizationManager(z.enum(LOCALES).parse(rawLocale));
  return withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    if (!location) return null;
    return (await ensureWebchatConnection(db, location.id)).externalId;
  });
}
