import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";
import { qrSvg } from "@/lib/qr";
import { BrandMark } from "./brand";
import { PrintButton } from "./print-button";

/**
 * A printable A4 counter poster: one big QR to the business's Google review form, and
 * optionally a second one to its chat page. Everything else is hidden when printing.
 */
export async function ReviewPoster({
  businessName,
  reviewUrl,
  chatUrl,
  brandColor,
}: {
  businessName: string;
  reviewUrl: string;
  chatUrl: string | null;
  brandColor: string | null;
}) {
  const t = await getTranslations("Poster");
  const [reviewQr, chatQr] = await Promise.all([qrSvg(reviewUrl), chatUrl ? qrSvg(chatUrl) : null]);
  const style = brandColor ? ({ "--brand": brandColor } as CSSProperties) : undefined;

  return (
    <div className="grid justify-items-center gap-6 bg-muted/40 p-4 sm:p-8 print:block print:bg-white print:p-0">
      <style>{"@page { size: A4; margin: 0 }"}</style>
      <div className="flex flex-wrap items-center justify-center gap-3 print:hidden">
        <PrintButton>{t("print")}</PrintButton>
        <p className="max-w-sm text-sm text-muted-foreground">{t("printHint")}</p>
      </div>

      <article
        style={style}
        data-testid="review-poster"
        className="flex aspect-[210/297] w-full max-w-[210mm] flex-col items-center justify-between gap-6 bg-white p-[12mm] text-center text-neutral-900 shadow-xl print:h-[297mm] print:w-[210mm] print:max-w-none print:shadow-none"
      >
        <header className="grid gap-2">
          <p className="text-[clamp(1rem,3vw,1.5rem)] font-medium text-neutral-500">{businessName}</p>
          <h1 className="text-[clamp(2rem,7vw,3.75rem)] leading-tight font-semibold tracking-tight text-balance">
            {t("title")}
          </h1>
          <p className="text-[clamp(1rem,3vw,1.5rem)] text-neutral-600 text-balance">{t("subtitle")}</p>
        </header>

        <div className="grid justify-items-center gap-3">
          <p aria-hidden className="text-[clamp(1.5rem,5vw,2.5rem)] tracking-[0.2em] text-amber-400">
            ★★★★★
          </p>
          <div
            data-testid="review-qr"
            className="w-[min(60vw,90mm)] rounded-3xl p-4 ring-4 ring-[var(--brand)] print:w-[90mm] [&_svg]:h-auto [&_svg]:w-full"
            // Server-generated SVG from our own QR library, not user input
            dangerouslySetInnerHTML={{ __html: reviewQr }}
          />
          <p className="text-[clamp(1rem,3vw,1.375rem)] font-medium">{t("scan")}</p>
        </div>

        <footer className="grid w-full gap-4">
          {chatQr ? (
            <div className="flex items-center justify-center gap-4 rounded-2xl bg-neutral-100 p-4 text-left">
              <div
                className="w-[min(18vw,28mm)] shrink-0 [&_svg]:h-auto [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: chatQr }}
              />
              <div className="grid gap-1">
                <p className="text-[clamp(0.9rem,2.5vw,1.25rem)] font-semibold">{t("chatTitle")}</p>
                <p className="text-[clamp(0.8rem,2vw,1rem)] text-neutral-600">{t("chatText")}</p>
              </div>
            </div>
          ) : null}
          <p className="text-sm text-neutral-500">{t("thanks")}</p>
          {/* A small signature: everyone who scans the poster sees it */}
          <p className="flex items-center justify-center gap-1.5 text-[10px] text-neutral-400">
            <BrandMark className="size-3.5" />
            {t("madeWith")}
          </p>
        </footer>
      </article>
    </div>
  );
}
