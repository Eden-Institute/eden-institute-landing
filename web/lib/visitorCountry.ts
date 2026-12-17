// Is this visitor in the US? Asked once per page, for the checkout reminder box
// (founder tap 2026-12-16, "Yes, pre-tick for US (Recommended)").
//
// The country comes ONLY from our own endpoint /api/visitor-country (api/visitor-country.ts),
// which answers with Vercel's `x-vercel-ip-country` request header. It is never guessed from
// the browser's time zone or language: those would tick the box for people outside the US.
//
// Fail closed: a missing header, an error, a non-200 answer, anything that is not a
// two-letter code, or no answer within VISITOR_COUNTRY_TIMEOUT_MS all mean "unknown",
// and unknown leaves the box unticked.

// credentials "same-origin" (L2 review 12/16): Vercel Bot Protection is set to Challenge, and a browser
// that passed it carries a cookie on same-origin requests; "omit" would drop that cookie, the endpoint
// could be challenged, and every visitor would read as unknown, with nothing showing it.
export const VISITOR_COUNTRY_URL = "/api/visitor-country";
/**
 * The longest we wait for the country; after this the box stays as it is.
 * Was 1500 until 2026-12-17: the endpoint's FIRST answer of a visit can be a cold start, and
 * live on /guide/frozen-knot that day it took 1,513 ms (the next call: 98 ms), so a US visitor
 * got an unticked box (SEO saw the same on /guide/still-water 12/16). A late tick never
 * overrides a box the shopper has touched (usePretickForUs in CheckoutContact.tsx), and the
 * consent sent is the box as it reads when she presses the button. On a page that opens AT
 * the box (/guide/:slug#buy-guide) she may see it tick itself a moment after landing.
 */
export const VISITOR_COUNTRY_TIMEOUT_MS = 5000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** One lookup: the server-reported two-letter country, or null for anything else. Never throws. */
export async function lookupVisitorCountry(
  fetchImpl: FetchLike | undefined = typeof fetch === "function" ? fetch : undefined,
  timeoutMs: number = VISITOR_COUNTRY_TIMEOUT_MS,
): Promise<string | null> {
  if (!fetchImpl) return null;
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      ctrl?.abort();
      resolve(null);
    }, timeoutMs);
  });
  const ask = (async () => {
    try {
      const res = await fetchImpl(VISITOR_COUNTRY_URL, { signal: ctrl?.signal, credentials: "same-origin" });
      if (!res.ok) return null;
      const body = (await res.json()) as { country?: unknown };
      const c = body?.country;
      return typeof c === "string" && /^[A-Z]{2}$/.test(c) ? c : null;
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([ask, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

let pending: Promise<string | null> | null = null;
let known: string | null | undefined;

/**
 * The page's one lookup, shared by every buy box on it. In the unit-test runner it
 * answers null without touching fetch (tests that need a country mock this module),
 * so the many tests that stub fetch for other calls never see an extra request.
 */
export function getVisitorCountry(): Promise<string | null> {
  if (import.meta.env.MODE === "test") return Promise.resolve(null);
  if (!pending) {
    pending = lookupVisitorCountry().then((c) => {
      known = c;
      return c;
    });
  }
  return pending;
}

/** The country if this page has already looked it up, so a box mounted later can start ticked. */
export function knownVisitorCountry(): string | null | undefined {
  return known;
}
