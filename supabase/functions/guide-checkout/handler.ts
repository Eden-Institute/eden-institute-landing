// guide-checkout: the Deep-Dive Guide's email path into Stripe.
//
// HISTORY. The quiz emails' "$4.99" button links /go/deep-dive/<slug>. Until 2026-12-20,
// vercel.json redirected that to this function, and every GET minted a live Stripe Checkout
// Session with no email (#217, 2026-06-24: the /guide SPA page often failed to boot in mail
// apps, so a plain server redirect was the only reliable way in). Two costs, read in Stripe
// 2026-12-20 (30 days): 27 of 40 left checkouts were these sessions, 8 of them in 8 seconds
// on 12/2 (one per pattern, in order: a crawler with a browser User-Agent that
// isBotUserAgent cannot catch), none had an email, so no reminder could ever go, and
// nobody reached the card step on any of them.
//
// NOW. /go/deep-dive/<slug> is a static Astro page (web/pages/go/deep-dive/[slug].astro):
// plain HTML that renders in any mail app, with the email box, the one-reminder box and
// the $4.99 button in a real <form method="post"> aimed here. So:
//   GET   never mints a session. 302 to the guide page's buy box (/guide/<slug>#buy-guide).
//         Only stale direct links reach it once vercel.json stops redirecting here, and
//         during a deploy window it keeps the email link working (no redirect loop).
//   POST  the form. Unknown slug -> /assessment. Crawler UA -> the guide page, no session.
//         No usable email -> back to the static page at #email-missing (no session).
//         Else create-checkout with the email, the reminder choice and the page's
//         attribution, then 303 to Stripe. Any failure -> the static page at #checkout-error.
// It still reuses create-checkout as the single source of truth for the price and the
// metadata, so stripe-webhook still flips quiz_completions.purchased_guide.
//
// Public endpoint (verify_jwt=false in supabase/config.toml): a quiz taker arrives from an
// email with no Supabase session.

import { isBotUserAgent } from "../_shared/bot-user-agent.ts";
import { cleanContactEmail } from "../_shared/contact-email.ts";
import { deepDivePatternName } from "../_shared/deep-dive-patterns.ts";
import { INTERNAL_CALL_HEADER } from "../_shared/internal-call.ts";

export const SITE = "https://edeninstitute.health";
/** The longest attribution JSON we pass on; create-checkout sanitizes and caps every field anyway. */
const MAX_ATTRIBUTION_CHARS = 4000;

export interface GuideCheckoutDeps {
  supabaseUrl: string;
  fetch?: typeof fetch;
  /**
   * The card-testing limit, counted against the SHOPPER's IP (this incoming request carries
   * it). index.ts passes _shared/checkout-rate-limit.ts's enforceCheckoutRateLimit. 2026-12-20:
   * before this, only create-checkout counted, and it saw this function's outbound IP, one
   * bucket shared by every Deep-Dive email buyer. Fails open, like the limiter itself.
   */
  rateLimit?: (req: Request) => Promise<{ allowed: boolean }>;
  /** The service-role key, sent as INTERNAL_CALL_HEADER so create-checkout skips its shared-IP count. */
  internalSecret?: string;
}

const noStore = { "Cache-Control": "no-store" };
const go = (location: string, status: 302 | 303) =>
  new Response(null, { status, headers: { Location: location, ...noStore } });

export const staticPage = (slug: string) => `${SITE}/go/deep-dive/${slug}`;
export const guidePage = (slug: string) => `${SITE}/guide/${slug}`;

/** The page's hidden `attribution` field: a JSON object or nothing. Never throws. */
export function parseAttributionField(raw: FormDataEntryValue | null): Record<string, unknown> | undefined {
  if (typeof raw !== "string" || !raw || raw.length > MAX_ATTRIBUTION_CHARS) return undefined;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export async function handleGuideCheckout(req: Request, deps: GuideCheckoutDeps): Promise<Response> {
  const url = new URL(req.url);

  if (req.method !== "POST") {
    const slug = (url.searchParams.get("slug") || "").toLowerCase().trim();
    if (!deepDivePatternName(slug)) return go(`${SITE}/assessment`, 302);
    return go(`${guidePage(slug)}#buy-guide`, 302);
  }

  const form = await req.formData().catch(() => null);
  const slug = String(form?.get("slug") ?? "").toLowerCase().trim();
  const name = deepDivePatternName(slug);
  if (!form || !name) return go(`${SITE}/assessment`, 303);

  // A crawler that submits forms still gets no Stripe session.
  if (isBotUserAgent(req.headers.get("user-agent"))) return go(guidePage(slug), 303);

  const email = cleanContactEmail(String(form.get("email") ?? ""));
  if (!email) return go(`${staticPage(slug)}#email-missing`, 303);

  if (deps.rateLimit) {
    const rl = await deps.rateLimit(req).catch(() => ({ allowed: true }));
    if (!rl.allowed) return go(`${staticPage(slug)}#checkout-error`, 303);
  }

  const reminder = form.get("reminder_consent") === "true";
  const attribution = parseAttributionField(form.get("attribution"));

  try {
    const res = await (deps.fetch ?? fetch)(`${deps.supabaseUrl}/functions/v1/create-checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(deps.internalSecret ? { [INTERNAL_CALL_HEADER]: deps.internalSecret } : {}),
      },
      body: JSON.stringify({
        lookup_key: "deep_dive_guide",
        constitution_type: slug,
        constitution_nickname: name,
        email,
        reminder_consent: reminder,
        ...(attribution ? { attribution } : {}),
        success_url: `${guidePage(slug)}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: staticPage(slug),
      }),
    });
    const data = await res.json().catch(() => ({}));
    // Only Stripe's own hosted checkout, never another host, even from our own create-checkout.
    if (data && typeof data.url === "string" && data.url.startsWith("https://checkout.stripe.com/")) return go(data.url, 303);
    console.error("guide-checkout: create-checkout returned no url", { status: res.status, code: data?.code });
  } catch (e) {
    console.error("guide-checkout error", String(e));
  }
  return go(`${staticPage(slug)}#checkout-error`, 303);
}
