// deno test --no-lock --allow-env --allow-net --allow-read supabase/functions/guide-checkout/
//
// guide-checkout (2026-12-20): a GET never mints a Stripe session; only the static page's
// form POST does, and only with a usable email. See ./handler.ts.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleGuideCheckout, parseAttributionField } from "./handler.ts";
import { INTERNAL_CALL_HEADER } from "../_shared/internal-call.ts";

const BASE = "https://example.supabase.co";
const FN = `${BASE}/functions/v1/guide-checkout`;
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

type Call = { url: string; body: Record<string, unknown>; headers: Headers };

function fakeFetch(reply: unknown = { url: "https://checkout.stripe.com/c/pay/cs_live_x" }, status = 200) {
  const calls: Call[] = [];
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")), headers: new Headers(init?.headers) });
    return Promise.resolve(new Response(JSON.stringify(reply), { status }));
  }) as typeof fetch;
  return { f, calls };
}

function post(fields: Record<string, string>, ua = BROWSER_UA) {
  return new Request(FN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": ua },
    body: new URLSearchParams(fields).toString(),
  });
}

Deno.test("GET never calls create-checkout: known slug -> the guide's buy box", async () => {
  const { f, calls } = fakeFetch();
  const res = await handleGuideCheckout(new Request(`${FN}?slug=frozen-knot`, { headers: { "User-Agent": BROWSER_UA } }), {
    supabaseUrl: BASE,
    fetch: f,
  });
  assertEquals(res.status, 302);
  assertEquals(res.headers.get("Location"), "https://edeninstitute.health/guide/frozen-knot#buy-guide");
  assertEquals(calls.length, 0);
});

Deno.test("GET of all eight slugs in a row (the 12/2 crawler) mints nothing", async () => {
  const { f, calls } = fakeFetch();
  for (const slug of ["burning-bowstring", "drawn-bowstring", "frozen-knot", "open-flame", "overflowing-cup", "pressure-cooker", "spent-candle", "still-water"]) {
    const res = await handleGuideCheckout(new Request(`${FN}?slug=${slug}`), { supabaseUrl: BASE, fetch: f });
    assertEquals(res.status, 302);
  }
  assertEquals(calls.length, 0);
});

Deno.test("GET with an unknown or missing slug -> the assessment", async () => {
  const { f } = fakeFetch();
  for (const q of ["?slug=nope", ""]) {
    const res = await handleGuideCheckout(new Request(`${FN}${q}`), { supabaseUrl: BASE, fetch: f });
    assertEquals(res.headers.get("Location"), "https://edeninstitute.health/assessment");
  }
});

Deno.test("POST with an email: create-checkout gets the email, reminder and attribution, then 303 to Stripe", async () => {
  const { f, calls } = fakeFetch();
  const res = await handleGuideCheckout(
    post({
      slug: "Frozen-Knot ",
      email: " mom@example.com ",
      reminder_consent: "true",
      attribution: JSON.stringify({ utm_source: "email", utm_campaign: "quiz_day14" }),
    }),
    { supabaseUrl: BASE, fetch: f },
  );
  assertEquals(res.status, 303);
  assertEquals(res.headers.get("Location"), "https://checkout.stripe.com/c/pay/cs_live_x");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, `${BASE}/functions/v1/create-checkout`);
  assertEquals(calls[0].body, {
    lookup_key: "deep_dive_guide",
    constitution_type: "frozen-knot",
    constitution_nickname: "The Frozen Knot",
    email: "mom@example.com",
    reminder_consent: true,
    attribution: { utm_source: "email", utm_campaign: "quiz_day14" },
    success_url: "https://edeninstitute.health/guide/frozen-knot?session_id={CHECKOUT_SESSION_ID}",
    cancel_url: "https://edeninstitute.health/go/deep-dive/frozen-knot",
  });
});

Deno.test("POST without the reminder box ticked sends reminder_consent false, and no attribution key when absent", async () => {
  const { f, calls } = fakeFetch();
  await handleGuideCheckout(post({ slug: "still-water", email: "mom@example.com" }), { supabaseUrl: BASE, fetch: f });
  assertEquals(calls[0].body.reminder_consent, false);
  assert(!("attribution" in calls[0].body));
});

Deno.test("POST with a blank or unusable email: no session, back to the page's message", async () => {
  const { f, calls } = fakeFetch();
  for (const email of ["", "   ", "not-an-email", "mom@example.com."]) {
    const res = await handleGuideCheckout(post({ slug: "open-flame", email }), { supabaseUrl: BASE, fetch: f });
    assertEquals(res.status, 303);
    assertEquals(res.headers.get("Location"), "https://edeninstitute.health/go/deep-dive/open-flame#email-missing");
  }
  assertEquals(calls.length, 0);
});

Deno.test("POST from a crawler User-Agent: no session", async () => {
  const { f, calls } = fakeFetch();
  const res = await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }, "Googlebot/2.1"), {
    supabaseUrl: BASE,
    fetch: f,
  });
  assertEquals(res.headers.get("Location"), "https://edeninstitute.health/guide/open-flame");
  assertEquals(calls.length, 0);
});

Deno.test("POST with an unknown slug: no session, the assessment", async () => {
  const { f, calls } = fakeFetch();
  const res = await handleGuideCheckout(post({ slug: "evil", email: "mom@example.com" }), { supabaseUrl: BASE, fetch: f });
  assertEquals(res.headers.get("Location"), "https://edeninstitute.health/assessment");
  assertEquals(calls.length, 0);
});

Deno.test("create-checkout refuses or throws: back to the page's error line, never a dead end", async () => {
  for (const make of [
    () => fakeFetch({ error: "Too many checkout attempts.", code: "RATE_LIMITED" }, 429).f,
    () => fakeFetch({ url: "http://not-https.example" }).f,
    () => fakeFetch({ url: "https://evil.example/c/pay" }).f,
    () => (() => Promise.reject(new Error("network"))) as unknown as typeof fetch,
  ]) {
    const res = await handleGuideCheckout(post({ slug: "spent-candle", email: "mom@example.com" }), {
      supabaseUrl: BASE,
      fetch: make(),
    });
    assertEquals(res.status, 303);
    assertEquals(res.headers.get("Location"), "https://edeninstitute.health/go/deep-dive/spent-candle#checkout-error");
  }
});

Deno.test("parseAttributionField: objects only, never throws", () => {
  assertEquals(parseAttributionField('{"utm_source":"email"}'), { utm_source: "email" });
  assertEquals(parseAttributionField("[1,2]"), undefined);
  assertEquals(parseAttributionField("not json"), undefined);
  assertEquals(parseAttributionField(""), undefined);
  assertEquals(parseAttributionField(null), undefined);
  assertEquals(parseAttributionField("x".repeat(4001)), undefined);
});

// 2026-12-20: the card-testing limit counts the SHOPPER's IP here; create-checkout skips its
// shared-IP count for our internal header.
function limiter(allowed: boolean | "throw") {
  const seen: Request[] = [];
  const fn = (r: Request) => {
    seen.push(r);
    return allowed === "throw" ? Promise.reject(new Error("db down")) : Promise.resolve({ allowed });
  };
  return { fn, seen };
}

Deno.test("POST over the shopper's limit: no session, the page's error line", async () => {
  const { f, calls } = fakeFetch();
  const rl = limiter(false);
  const res = await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }), {
    supabaseUrl: BASE, fetch: f, rateLimit: rl.fn, internalSecret: "svc",
  });
  assertEquals(res.headers.get("Location"), "https://edeninstitute.health/go/deep-dive/open-flame#checkout-error");
  assertEquals(rl.seen.length, 1);
  assertEquals(calls.length, 0);
});

Deno.test("POST under the limit: create-checkout gets the internal header", async () => {
  const { f, calls } = fakeFetch();
  const rl = limiter(true);
  const res = await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }), {
    supabaseUrl: BASE, fetch: f, rateLimit: rl.fn, internalSecret: "svc",
  });
  assertEquals(res.status, 303);
  assertEquals(calls[0].headers.get(INTERNAL_CALL_HEADER), "svc");
  assertEquals(calls[0].headers.get("Content-Type"), "application/json");
});

Deno.test("the limiter failing fails open, like the limiter itself", async () => {
  const { f, calls } = fakeFetch();
  const res = await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }), {
    supabaseUrl: BASE, fetch: f, rateLimit: limiter("throw").fn,
  });
  assertEquals(res.headers.get("Location"), "https://checkout.stripe.com/c/pay/cs_live_x");
  assertEquals(calls.length, 1);
});

Deno.test("no internal secret: no internal header (create-checkout keeps its own count)", async () => {
  const { f, calls } = fakeFetch();
  await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }), { supabaseUrl: BASE, fetch: f });
  assertEquals(calls[0].headers.get(INTERNAL_CALL_HEADER), null);
});

Deno.test("GET, blank email, crawler and unknown slug never touch the limiter", async () => {
  const { f } = fakeFetch();
  const rl = limiter(true);
  const deps = { supabaseUrl: BASE, fetch: f, rateLimit: rl.fn, internalSecret: "svc" };
  await handleGuideCheckout(new Request(`${FN}?slug=frozen-knot`), deps);
  await handleGuideCheckout(post({ slug: "open-flame", email: "" }), deps);
  await handleGuideCheckout(post({ slug: "open-flame", email: "mom@example.com" }, "Googlebot/2.1"), deps);
  await handleGuideCheckout(post({ slug: "evil", email: "mom@example.com" }), deps);
  assertEquals(rl.seen.length, 0);
});
