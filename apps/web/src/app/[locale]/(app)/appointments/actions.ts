"use server";

import { withTenant } from "@ai-asistan/db";
import {
  AppointmentError,
  AttendanceError,
  decideAppointment,
  dismissAppointment,
  markAttendance,
  redeemReferralReward,
  type EarnedReferral,
} from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganization } from "@/lib/session";
import { appUrl } from "@/lib/setup-data";

// Any member may work appointments; RLS limits location staff to their own locations.

const input = z.object({
  locale: z.enum(LOCALES),
  appointmentId: z.uuid(),
  decision: z.enum(["confirm", "decline"]),
});

export type DecideResult =
  | { ok: true; notified: boolean; phone: string | null; referralLink: string | null }
  | { error: "invalid" | AppointmentError["code"] };

export async function decideAction(raw: z.input<typeof input>): Promise<DecideResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    // No refresh here: the card keeps showing whether the customer was told (or whom to call);
    // the list catches up on its next automatic refresh
    const result = await decideAppointment(tenant, parsed.data, { appUrl: appUrl() });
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
  return { ok: true, notified: false, phone: null, referralLink: null };
}

export type AttendanceResult =
  { ok: true; earned: EarnedReferral | null } | { error: "invalid" | AttendanceError["code"] };

/** "Did they come?" after the appointment time; a friend's first visit unlocks both rewards. */
export async function attendanceAction(
  rawLocale: string,
  appointmentId: string,
  attended: boolean,
): Promise<AttendanceResult> {
  const parsed = z
    .object({ locale: z.enum(LOCALES), id: z.uuid(), attended: z.boolean() })
    .safeParse({ locale: rawLocale, id: appointmentId, attended });
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    const { earned } = await withTenant(tenant, (db) =>
      markAttendance(db, parsed.data.id, parsed.data.attended),
    );
    return { ok: true, earned };
  } catch (e) {
    if (e instanceof AttendanceError) return { error: e.code };
    throw e;
  }
}

/** The customer got the reward their friend earned them. */
export async function rewardUsedAction(rawLocale: string, referralId: string): Promise<AttendanceResult> {
  const parsed = z
    .object({ locale: z.enum(LOCALES), id: z.uuid() })
    .safeParse({ locale: rawLocale, id: referralId });
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganization(parsed.data.locale);
  try {
    await withTenant(tenant, (db) => redeemReferralReward(db, parsed.data.id));
  } catch (e) {
    if (e instanceof AttendanceError) return { error: e.code };
    throw e;
  }
  // No refresh: the row keeps showing "given"; the list catches up on its automatic refresh
  return { ok: true, earned: null };
}
