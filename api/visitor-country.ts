// The visitor's country, as Vercel reports it, for the checkout reminder box.
//
// WHY THIS EXISTS (founder tap 2026-12-16, "Yes, pre-tick for US (Recommended)").
// (Correction 12/17: the 12/16 reading "8 real shoppers left checkout, 7 got no reminder only
// because the box was unticked" was wrong. All 8 were $4.99 Deep-Dive sessions with no email from
// the /go/deep-dive direct link (then a redirect that minted a session per GET; a static buy page
// with this same box since 2026-12-20), and none had a /results visit before it.) The box now starts
// TICKED for a visitor in the US, and unticked everywhere else and whenever the
// country is unknown. The site is static (Astro, output: "static"), so the page
// itself cannot read request headers; this tiny Edge function does it instead.
//
// WHERE THE COUNTRY COMES FROM: Vercel's own `x-vercel-ip-country` request header,
// which Vercel's edge network adds to every request from the visitor's IP address
// (an ISO 3166-1 alpha-2 code such as "US"). No paid service, no lookup table, and
// nothing is stored or logged: the IP and the country are read and answered, that is all.
//
// The answer is `{ "country": "US" }`, or `{ "country": null }` when the header is
// missing or not a two-letter code (local dev, an unusual proxy). The client
// (web/lib/visitorCountry.ts) ticks the box only for exactly "US".
//
// Cache: `private` so no shared cache (Vercel's CDN included) can hand one visitor's
// country to another; a short browser max-age so the next page in the same visit
// answers from the browser's own cache with no flicker.

export const COUNTRY_HEADER = 'x-vercel-ip-country';

export const RESPONSE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, max-age=600',
  'X-Robots-Tag': 'noindex',
};

/** A two-letter country code from the header, upper-cased, or null. */
export function countryFromHeader(value: string | null): string | null {
  const v = (value ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? v : null;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const country = countryFromHeader(req.headers.get(COUNTRY_HEADER));
  return new Response(req.method === 'HEAD' ? null : JSON.stringify({ country }), {
    status: 200,
    headers: RESPONSE_HEADERS,
  });
}

export const config = { runtime: 'edge' };
