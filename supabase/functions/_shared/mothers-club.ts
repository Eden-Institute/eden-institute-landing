// supabase/functions/_shared/mothers-club.ts
//
// The free 9-week Starter for Megan Myrick's Mothers Club (/mothers-club, 2026-12-22). The whole handler, apart
// from the function so it can be tested. The 100-gift cap, one-per-family and the list sign-up live in one database
// call (mothers_club_claim), so nothing here has to count.

import { cleanContactEmail } from "./contact-email.ts";
import { bumpRateBucket, clientIp } from "./rate-bucket.ts";

export const IP_PER_HOUR = 30; // a club meeting can share one wifi
export const EMAIL_PER_HOUR = 5;
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;

export interface ClubClaim { email: string; first_name: string; band: "sprouts" | "seedlings"; attribution: Record<string, string> }

export function parseClubClaim(body: Record<string, unknown>): { ok: true; value: ClubClaim } | { ok: false; message: string } {
  const first = typeof body.first_name === "string" ? body.first_name.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  if (!first) return { ok: false, message: "Please add your first name." };
  const email = cleanContactEmail(typeof body.email === "string" ? body.email : null);
  if (!email) return { ok: false, message: "Please check your email address." };
  if (body.band !== "sprouts" && body.band !== "seedlings") return { ok: false, message: "Please choose Sprouts or Seedlings." };
  const a = body.attribution && typeof body.attribution === "object" ? body.attribution as Record<string, unknown> : {};
  const attribution: Record<string, string> = {};
  for (const k of UTM) if (typeof a[k] === "string" && a[k]) attribution[k] = (a[k] as string).slice(0, 200);
  return { ok: true, value: { email: email.toLowerCase(), first_name: first, band: body.band, attribution } };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const TRY_AGAIN = "Something went wrong. Please try again in a minute.";

async function rpc<T>(url: string, key: string, name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(args),
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status}: ${t.slice(0, 200)}`);
  return JSON.parse(t) as T;
}

/** Fire-and-forget nudge to starter-fulfill. Never throws: the 10-minute drain sends anything this misses. */
async function kickStarter(url: string, key: string, sessionId: string): Promise<void> {
  try {
    const res = await fetch(`${url}/functions/v1/starter-fulfill`, {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ session_id: sessionId }),
    });
    await res.body?.cancel();
    if (!res.ok) console.warn(`mothers-club: starter-fulfill kick returned ${res.status}; the drain will pick it up`);
  } catch (err) {
    console.warn("mothers-club: starter-fulfill kick failed; the drain will pick it up:", err instanceof Error ? err.message : String(err));
  }
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  try {
    if (req.method === "GET") return json(200, { open: await rpc<boolean>(url, key, "mothers_club_open", {}) });
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return json(400, { error: "invalid", message: TRY_AGAIN });
    if (typeof body.website === "string" && body.website.trim()) return json(200, { ok: true }); // honeypot: pretend success
    const parsed = parseClubClaim(body);
    if (!parsed.ok) return json(400, { error: "invalid", message: parsed.message });
    const c = parsed.value;
    const ip = clientIp(req);
    const [ipCount, emailCount] = await Promise.all([
      ip ? bumpRateBucket({ supabaseUrl: url, serviceKey: key, key: `mothers_club:ip:${ip}`, windowSeconds: 3600 }) : Promise.resolve(null),
      bumpRateBucket({ supabaseUrl: url, serviceKey: key, key: `mothers_club:email:${c.email}`, windowSeconds: 3600 }),
    ]);
    if ((ipCount ?? 0) > IP_PER_HOUR || (emailCount ?? 0) > EMAIL_PER_HOUR) {
      return json(429, { error: "too_many", message: "Please try again in about an hour." });
    }
    const out = await rpc<{ status: string; key: string | null }>(url, key, "mothers_club_claim", {
      p_email: c.email, p_first_name: c.first_name, p_band: c.band, p_attribution: c.attribution,
    });
    if (out.status === "full") return json(200, { full: true });
    if (out.status === "claimed" && out.key) {
      const kick = kickStarter(url, key, out.key);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(kick); else await kick;
    }
    return json(200, { ok: true });
  } catch (err) {
    console.error("mothers-club:", err instanceof Error ? err.message : String(err));
    return json(500, { error: "failed", message: TRY_AGAIN });
  }
}
