import { lookup, type LookupAddress, type LookupOptions } from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch } from "undici";

export type FetchErrorCode =
  | "invalid_url"
  | "blocked_address"
  | "fetch_failed"
  | "http_error"
  | "unsupported_type"
  | "too_large"
  | "too_many_redirects";

export class FetchPageError extends Error {
  constructor(readonly code: FetchErrorCode) {
    super(code);
  }
}

/** Only public unicast addresses: no loopback, private, link-local (cloud metadata) or reserved ranges. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  return ipaddr.process(address).range() === "unicast";
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup used for every connection, redirects included: rejects hostnames that resolve to
 * internal addresses at connect time, so DNS rebinding cannot slip past an earlier check.
 */
export function publicOnlyLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const [first] = addresses;
    if (!first || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error("blocked_address"), { code: "EBLOCKED" }), []);
    }
    if (options.all) return callback(null, addresses);
    callback(null, first.address, first.family);
  });
}

const agent = new Agent({
  connect: { lookup: publicOnlyLookup },
  headersTimeout: 10_000,
  bodyTimeout: 10_000,
});

/** Rejects URLs that can't be a public website before any connection is made. */
export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchPageError("invalid_url");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new FetchPageError("invalid_url");
  }
  if (url.port && !["80", "443"].includes(url.port)) throw new FetchPageError("invalid_url");
  // IP literals skip DNS, so the lookup guard never sees them
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (ipaddr.isValid(host) && !isPublicAddress(host)) throw new FetchPageError("blocked_address");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new FetchPageError("blocked_address");
  }
  return url;
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

async function readLimited(body: AsyncIterable<Uint8Array> | null): Promise<string> {
  if (!body) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early (the throw) cancels the stream
  for await (const value of body) {
    size += value.byteLength;
    if (size > MAX_BYTES) throw new FetchPageError("too_large");
    parts.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

export interface FetchedPage {
  url: string;
  contentType: "html" | "text";
  body: string;
}

/** Fetches a public web page for the knowledge base. Redirects are followed by hand so each hop is checked. */
export async function fetchPublicPage(raw: string): Promise<FetchedPage> {
  let url = parsePublicUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res;
    try {
      res = await fetch(url, {
        dispatcher: agent,
        redirect: "manual",
        headers: {
          "user-agent": "AIAsistanBot/1.0 (+knowledge base import)",
          accept: "text/html,text/plain",
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      const cause = (e as { cause?: { code?: string } }).cause;
      throw new FetchPageError(cause?.code === "EBLOCKED" ? "blocked_address" : "fetch_failed");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) throw new FetchPageError("http_error");
      url = parsePublicUrl(new URL(location, url).toString());
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new FetchPageError("http_error");
    }
    const type = res.headers.get("content-type") ?? "";
    const contentType = type.includes("html") ? "html" : type.startsWith("text/plain") ? "text" : null;
    if (!contentType) {
      await res.body?.cancel();
      throw new FetchPageError("unsupported_type");
    }
    return { url: url.toString(), contentType, body: await readLimited(res.body) };
  }
  throw new FetchPageError("too_many_redirects");
}
