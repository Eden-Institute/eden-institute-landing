// deno test supabase/functions/_shared/signup-events.test.ts
// Audit sec 5 fix 2 (2026-11-30): one signup_events row per accepted sign-up.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSignupEventRow, recordSignupEvent, type SignupEventInput } from "./signup-events.ts";

const base: SignupEventInput = {
  email: "jane@example.com",
  entryFunnel: "edens_table",
  source: "seedlings_magnet",
  sourceUrl: "https://edeninstitute.health/freebies",
  referrer: "https://www.facebook.com/",
  utm: { utm_source: "facebook", utm_medium: "group_post", utm_campaign: null, utm_term: null, utm_content: null },
  lastRaw: undefined,
  heardAbout: null,
  waitlistSignupId: "11111111-1111-4111-8111-111111111111",
  newSignup: false,
};

Deno.test("row: funnel, source, first touch, list row and new_signup as given; no last touch when none sent", () => {
  assertEquals(buildSignupEventRow(base), {
    email: "jane@example.com",
    entry_funnel: "edens_table",
    source: "seedlings_magnet",
    source_url: "https://edeninstitute.health/freebies",
    referrer: "https://www.facebook.com/",
    utm_source: "facebook",
    utm_medium: "group_post",
    utm_campaign: null,
    utm_term: null,
    utm_content: null,
    heard_about: null,
    waitlist_signup_id: "11111111-1111-4111-8111-111111111111",
    new_signup: false,
  });
});

Deno.test("row: last touch becomes attr_last_*, sanitized; unknown keys and bad click names dropped", () => {
  const row = buildSignupEventRow({
    ...base,
    lastRaw: { utm_source: " newsletter ", utm_medium: "email", click: "fbclid", evil: "x" },
  });
  assertEquals(row.attr_last_utm_source, "newsletter");
  assertEquals(row.attr_last_utm_medium, "email");
  assertEquals(row.attr_last_click, "fbclid");
  assertEquals("attr_last_evil" in row, false);
  const bad = buildSignupEventRow({ ...base, lastRaw: { click: "javascript:alert(1)" } });
  assertEquals("attr_last_click" in bad, false);
});

Deno.test("row: malformed last touch (string, array, null) is simply absent", () => {
  for (const lastRaw of ["facebook", [1, 2], null, 42]) {
    const row = buildSignupEventRow({ ...base, lastRaw });
    assertEquals(Object.keys(row).some((k) => k.startsWith("attr_last_")), false);
  }
});

Deno.test("row: quiz funnel has no list row and unknown new_signup", () => {
  const row = buildSignupEventRow({ ...base, entryFunnel: "quiz_funnel", source: "constitution_assessment", waitlistSignupId: null, newSignup: null });
  assertEquals(row.waitlist_signup_id, null);
  assertEquals(row.new_signup, null);
});

Deno.test("record: POSTs the row to signup_events with the service key, return=minimal", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const ok = await recordSignupEvent({ email: "a@b.co" }, {
    supabaseUrl: "https://x.supabase.co",
    serviceKey: "svc",
    post: (url, init) => { calls.push({ url, init }); return Promise.resolve(new Response(null, { status: 201 })); },
  });
  assertEquals(ok, true);
  assertEquals(calls[0].url, "https://x.supabase.co/rest/v1/signup_events");
  assertEquals(calls[0].init.method, "POST");
  assertEquals((calls[0].init.headers as Record<string, string>).Prefer, "return=minimal");
  assertEquals(JSON.parse(calls[0].init.body as string), { email: "a@b.co" });
});

Deno.test("record: a 4xx/5xx answer or a network error returns false and never throws", async () => {
  const opts = { supabaseUrl: "https://x.supabase.co", serviceKey: "svc" };
  assertEquals(await recordSignupEvent({}, { ...opts, post: () => Promise.resolve(new Response("permission denied", { status: 403 })) }), false);
  assertEquals(await recordSignupEvent({}, { ...opts, post: () => Promise.reject(new Error("network down")) }), false);
});
