import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

export interface UpcomingRow {
  id: string;
  /** "5 Kasım Perşembe" in the location's timezone; rows of a day share it */
  day: string;
  /** "15:00" */
  time: string;
  service: string;
  customerName: string;
  phone: string | null;
  value: string | null;
  locationName: string | null;
  conversationId: string | null;
  /** "🎁 Ayşe brought them: 15% off" or "🎁 has a reward: 100 TL off" */
  gift: string | null;
}

function telHref(phone: string): string {
  return `tel:+${phone.replace(/^0/, "90")}`;
}

/**
 * Confirmed appointments as an agenda: one block per day, a row per appointment in time order.
 * A table on wide screens; on phones each row folds into two lines so nothing scrolls sideways.
 */
export async function UpcomingTable({ rows }: { rows: UpcomingRow[] }) {
  const t = await getTranslations("Appointments.table");
  const days = [...new Set(rows.map((r) => r.day))];
  const showLocation = rows.some((r) => r.locationName);

  return (
    <div className="grid gap-4" data-testid="upcoming-table">
      {days.map((day) => {
        const dayRows = rows.filter((r) => r.day === day);
        return (
          <section key={day} className="overflow-hidden rounded-2xl bg-background ring-1 ring-foreground/10">
            <h3 className="flex items-center justify-between border-b bg-muted/40 px-4 py-2 text-sm font-medium">
              <span>{day}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {t("count", { count: dayRows.length })}
              </span>
            </h3>
            {/* Wide screens: a real table */}
            <table className="hidden w-full text-sm sm:table">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-20 px-4 py-2 font-medium">{t("time")}</th>
                  <th className="px-4 py-2 font-medium">{t("service")}</th>
                  <th className="px-4 py-2 font-medium">{t("customer")}</th>
                  <th className="px-4 py-2 font-medium">{t("phone")}</th>
                  {showLocation && <th className="px-4 py-2 font-medium">{t("location")}</th>}
                  <th className="px-4 py-2 text-right font-medium">{t("value")}</th>
                </tr>
              </thead>
              <tbody>
                {dayRows.map((r) => (
                  <tr key={r.id} className="border-t" data-testid="upcoming-row">
                    <td className="px-4 py-2.5 font-semibold tabular-nums">{r.time}</td>
                    <td className="px-4 py-2.5">
                      {r.service}
                      {r.gift && <span className="block text-xs text-brand">{r.gift}</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.conversationId ? (
                        <Link href={`/inbox/${r.conversationId}`} className="hover:underline">
                          {r.customerName}
                        </Link>
                      ) : (
                        r.customerName
                      )}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {r.phone ? (
                        <a href={telHref(r.phone)} className="hover:underline">
                          {r.phone}
                        </a>
                      ) : (
                        "–"
                      )}
                    </td>
                    {showLocation && <td className="px-4 py-2.5 text-muted-foreground">{r.locationName}</td>}
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.value ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* Phones: two compact lines per appointment */}
            <ul className="divide-y sm:hidden">
              {dayRows.map((r) => (
                <li key={r.id} className="grid grid-cols-[3.5rem_1fr_auto] gap-x-3 px-4 py-2.5 text-sm">
                  <span className="font-semibold tabular-nums">{r.time}</span>
                  <span className="min-w-0">
                    <span className="block truncate">{r.service}</span>
                    {r.gift && <span className="block truncate text-xs text-brand">{r.gift}</span>}
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.customerName}
                      {r.phone && (
                        <>
                          {" · "}
                          <a href={telHref(r.phone)} className="underline underline-offset-2">
                            {r.phone}
                          </a>
                        </>
                      )}
                      {r.locationName && <> · {r.locationName}</>}
                    </span>
                  </span>
                  <span className="text-right tabular-nums">{r.value ?? ""}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
