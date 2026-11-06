const VISITOR_KEY = "ai-asistan-visitor";

/**
 * Random id kept in this browser so a returning visitor continues the same chat; the booking
 * form uses it too, so a request and the chat are one conversation for the business.
 */
export function visitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
    const id = crypto.randomUUID().replaceAll("-", "");
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode, third-party iframe): the chat still works for this visit
    return crypto.randomUUID().replaceAll("-", "");
  }
}
