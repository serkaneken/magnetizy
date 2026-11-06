"use server";

import { withTenant } from "@ai-asistan/db";
import { closeOpenSlot, createOpenSlot, OpenSlotError } from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganization } from "@/lib/session";

// Any member may open slots; RLS limits location staff to their own locations.

const createInput = z.object({
  locale: z.enum(LOCALES),
  locationId: z.uuid(),
  catalogItemId: z.uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
});

export type SlotActionResult = { ok: true } | { error: "invalid" | OpenSlotError["code"] };

export async function createOpenSlotAction(raw: z.input<typeof createInput>): Promise<SlotActionResult> {
  const parsed = createInput.safeParse(raw);
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  const { locationId, catalogItemId, date, time } = parsed.data;
  try {
    await withTenant(tenant, (db) =>
      createOpenSlot(db, { locationId, catalogItemId, startsAt: `${date} ${time}` }),
    );
  } catch (e) {
    if (e instanceof OpenSlotError) return { error: e.code };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function closeOpenSlotAction(rawLocale: string, slotId: string): Promise<SlotActionResult> {
  const parsed = z
    .object({ locale: z.enum(LOCALES), id: z.uuid() })
    .safeParse({ locale: rawLocale, id: slotId });
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    await withTenant(tenant, (db) => closeOpenSlot(db, parsed.data.id));
  } catch (e) {
    if (e instanceof OpenSlotError) return { error: e.code };
    throw e;
  }
  refresh();
  return { ok: true };
}
