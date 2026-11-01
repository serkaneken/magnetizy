/**
 * Where to go after signing up or in, from a "?next=" parameter. Only our own claim links are
 * allowed, so the parameter can never send someone to another site.
 */
export function safeNext(raw: string | null | undefined): string | null {
  return raw && /^\/claim\/[A-Za-z0-9_-]{32}$/.test(raw) ? raw : null;
}
