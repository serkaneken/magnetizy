import { cn } from "cn";

/**
 * The Magnetizy mark: a white horseshoe magnet on a tile in the brand gradient (fresh blue to
 * cyan). Vector, so it stays sharp at every size and reads on light and dark backgrounds.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id="magnetizy-tile" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#3d5bf0" />
          <stop offset="0.55" stopColor="#1d6fe0" />
          <stop offset="1" stopColor="#1ecbf5" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="24" fill="url(#magnetizy-tile)" />
      <g
        transform="translate(22 20) scale(0.56)"
        fill="none"
        stroke="#ffffff"
        strokeWidth="9"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M12 90 V46 A38 38 0 0 1 88 46 V90 H70 V46 A20 20 0 0 0 30 46 V90 Z" />
        <path d="M12 74 H30 M70 74 H88 M50 8 V26" />
      </g>
    </svg>
  );
}

/** The wordmark as in the logo: lowercase, rounded, in the gradient. */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    // Bottom padding gives the gradient room for the descenders of g and y: the text is painted
    // with the background, and the background only covers the box
    <span
      className={cn("font-brand pb-[0.15em] font-semibold tracking-tight text-brand-gradient", className)}
    >
      magnetizy
    </span>
  );
}

/** Mark and wordmark side by side, for headers. */
export function BrandLogo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <BrandMark className={cn("size-8", markClassName)} />
      <BrandWordmark className="text-xl leading-tight" />
    </span>
  );
}
