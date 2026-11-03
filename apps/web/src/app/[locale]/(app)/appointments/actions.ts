"use server";

import { withTenant } from "@ai-asistan/db";
import { AppointmentError, decideAppointment, dismissAppointment } from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganization } from "@/lib/session";

// Any member may work appointments; RLS limits location staff to their own locations.

const input = z.object({
  locale: z.enum(LOCALES),
  appointmentId: z.uuid(),
  decision: z.enum(["confirm", "decline"]),
});

export type DecideResult =
  { ok: true; notified: boolean; phone: string | null } | { error: "invalid" | AppointmentError["code"] };

export async function decideAction(raw: z.input<typeof input>): Promise<DecideResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    // No refresh here: the card keeps showing whether the customer was told (or whom to call);
    // the list catches up on its next automatic refresh
    const result = await decideAppointment(tenant, parsed.data);
    return { ok: true, ...result };
  } catch (e) {
    if (e instanceof AppointmentError) return { error: e.code };
    throw e;
  }
}

/** Removes a request whose time passed unanswered (after calling the customer). */
export async function dismissAction(rawLocale: string, appointmentId: string): Promise<DecideResult> {
  const parsed = z
    .object({ locale: z.enum(LOCALES), id: z.uuid() })
    .safeParse({ locale: rawLocale, id: appointmentId });
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    await withTenant(tenant, (db) => dismissAppointment(db, parsed.data.id));
  } catch (e) {
    if (e instanceof AppointmentError) return { error: e.code };
    throw e;
  }
  return { ok: true, notified: false, phone: null };
}
