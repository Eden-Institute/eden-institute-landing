import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { EMAIL_PER_HOUR, handle, IP_PER_HOUR, parseClubClaim } from "./mothers-club.ts";
import { isStarterGiftDeliveryKey } from "./starter-gift.ts";

const GOOD = { first_name: " Sarah ", email: " Sarah@Example.com ", band: "sprouts", attribution: { utm_source: "partner", utm_term: "x", evil: "y" } };
const SQL = Deno.readTextFileSync(new URL("../../migrations/20261222190000_mothers_club_starter.sql", import.meta.url));

function world(claim: unknown, hits = 1) {
  Deno.env.set("SUPABASE_URL", "https://x.supabase.co");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "svc");
  // deno-lint-ignore no-explicit-any
  const seen = { claims: [] as any[], kicks: [] as any[] };
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input), body = init.body ? JSON.parse(String(init.body)) : null;
    const ok = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
    if (url.endsWith("/rpc/checkout_rate_bump")) return ok(hits);
    if (url.endsWith("/rpc/mothers_club_open")) return ok(true);
    if (url.endsWith("/rpc/mothers_club_claim")) { seen.claims.push(body); return claim === "down" ? ok({ message: "no" }, 500) : ok(claim); }
    if (url.endsWith("/starter-fulfill")) { seen.kicks.push(body); return ok({}); }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return seen;
}
const post = (b: unknown) => handle(new Request("https://f/mothers-club", { method: "POST", headers: { "x-real-ip": "1.2.3.4" }, body: JSON.stringify(b) }));

Deno.test("a claim: cleaned, sent once to the database, and only a NEW gift is delivered; a repeat reads the same", async () => {
  const seen = world({ status: "claimed", key: "gift_club_mothers_sprouts_ab" });
  const res = await post(GOOD);
  assertEquals([res.status, await res.json()], [200, { ok: true }]);
  assertEquals(seen.claims, [{ p_email: "sarah@example.com", p_first_name: "Sarah", p_band: "sprouts", p_attribution: { utm_source: "partner" } }]);
  assertEquals(seen.kicks, [{ session_id: "gift_club_mothers_sprouts_ab" }]);
  const again = world({ status: "already", key: null });
  const r2 = await post(GOOD);
  assertEquals([r2.status, await r2.json(), again.kicks.length], [200, { ok: true }, 0]);
});

Deno.test("full, too many tries, a bot, a bad form and a database error", async () => {
  world({ status: "full" });
  assertEquals(await (await post(GOOD)).json(), { full: true });
  for (const [hits, status] of [[EMAIL_PER_HOUR + 1, 429], [IP_PER_HOUR + 1, 429]]) {
    const seen = world({ status: "claimed", key: "k" }, hits);
    assertEquals([(await post(GOOD)).status, seen.claims.length], [status, 0]);
  }
  const bot = world({ status: "claimed", key: "k" });
  assertEquals([(await post({ ...GOOD, website: "http://spam" })).status, bot.claims.length], [200, 0]);
  for (const bad of [{ ...GOOD, first_name: "" }, { ...GOOD, email: "nope" }, { ...GOOD, band: "cultivators" }]) {
    const seen = world({});
    assertEquals([(await post(bad)).status, seen.claims.length], [400, 0]);
  }
  const down = world("down");
  assertEquals([(await post(GOOD)).status, down.kicks.length], [500, 0]);
});

Deno.test("the key uses the founder-gift email, and the SQL holds one cap in both places", () => {
  assertEquals(isStarterGiftDeliveryKey("gift_club_mothers_sprouts_ab"), true);
  assertMatch(SQL, /v_key := 'gift_club_mothers_'/);
  assertMatch(SQL, /c_cap\s+constant integer := 100;/);
  assertMatch(SQL, /select count\(\*\) < 100 from/);
  assertMatch(SQL, /pg_advisory_xact_lock/);
  for (const f of ["mothers_club_claim(text, text, text, jsonb)", "mothers_club_open()"]) assertEquals(SQL.includes(`revoke all on function public.${f} from public, anon, authenticated;`), true);
  const p = parseClubClaim({ ...GOOD, first_name: "<b>Ann</b>\n" });
  assertEquals(p.ok && /[<>\n]/.test(p.value.first_name), false);
});
