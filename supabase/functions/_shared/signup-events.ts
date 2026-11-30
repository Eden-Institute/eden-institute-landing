// supabase/functions/_shared/signup-events.ts
//
// One row in public.signup_events for EVERY accepted sign-up (marketing audit sec 5, fix 2; 2026-11-30).
//
// WHY. waitlist_signups is unique on (email, entry_funnel), and a repeat sign-up is a no-op there
// (resend-waitlist waitlistUpsert). Sprouts, Seedlings, Advent and Back to Eden Ch1 all share the
// edens_table funnel, so a family who took the Sprouts free week in October and the Seedlings week in
// November left one row: the second offer, and the channel that brought them back, were invisible.
// signup_events is append-only and never deduplicated, so both stay.
//
// WHAT A ROW HOLDS. The funnel and source of THIS sign-up, the first-touch fields the form sent
// (the same values waitlist_signups stores, src/lib/attribution.ts getAttribution), the last marked
// touch (attr_last_*, the same columns and sanitizer the orders table uses), the heard-about pick,
// the waitlist_signups row it landed on, and new_signup: true when this request created that row,
// false when the family was already on that list, null when unknown (the quiz funnel's row is owned
// by the quiz_completions trigger, and a failed list save has no row).
//
// RULES. Pure TypeScript here (vitest-free, Deno-tested in signup-events.test.ts). The insert is best
// effort: resend-waitlist logs a failure and carries on, so this can never fail a sign-up.

import { sanitizeLastTouch } from "./purchase-attribution.ts";

export interface SignupEventInput {
  email: string;
  entryFunnel: string;
  source: string | null;
  sourceUrl: string | null;
  referrer: string | null;
  utm: {
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    utm_term: string | null;
    utm_content: string | null;
  };
  /** The request body's `last` (untrusted). */
  lastRaw: unknown;
  heardAbout: string | null;
  waitlistSignupId: string | null;
  newSignup: boolean | null;
}

/** The signup_events row for one accepted sign-up. Never throws. */
export function buildSignupEventRow(input: SignupEventInput): Record<string, unknown> {
  let last: Record<string, string> = {};
  try {
    const l = sanitizeLastTouch(input.lastRaw);
    for (const [k, v] of Object.entries(l)) if (typeof v === "string" && v) last[`attr_last_${k}`] = v;
  } catch {
    last = {};
  }
  return {
    email: input.email,
    entry_funnel: input.entryFunnel,
    source: input.source,
    source_url: input.sourceUrl,
    referrer: input.referrer,
    utm_source: input.utm.utm_source,
    utm_medium: input.utm.utm_medium,
    utm_campaign: input.utm.utm_campaign,
    utm_term: input.utm.utm_term,
    utm_content: input.utm.utm_content,
    heard_about: input.heardAbout,
    waitlist_signup_id: input.waitlistSignupId,
    new_signup: input.newSignup,
    ...last,
  };
}

/**
 * Inserts the row. Best effort: returns false (and logs) on any failure, never throws.
 * `post` is injectable for tests.
 */
export async function recordSignupEvent(
  row: Record<string, unknown>,
  opts: { supabaseUrl: string; serviceKey: string; post?: (url: string, init: RequestInit) => Promise<Response> },
): Promise<boolean> {
  const post = opts.post ?? ((url: string, init: RequestInit) => fetch(url, init));
  try {
    const res = await post(`${opts.supabaseUrl}/rest/v1/signup_events`, {
      method: "POST",
      headers: {
        apikey: opts.serviceKey,
        Authorization: `Bearer ${opts.serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(row),
    });
    if (!res.ok) {
      console.error("signup event not saved (not blocking):", res.status, (await res.text().catch(() => "")).slice(0, 300));
      return false;
    }
    await res.body?.cancel().catch(() => {});
    return true;
  } catch (e) {
    console.error("signup event save error (not blocking):", e instanceof Error ? e.message : String(e));
    return false;
  }
}
