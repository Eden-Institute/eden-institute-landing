// Handler tests for the Online Year cart branch (OY2), with a fake PostgREST client and a fake Stripe.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleOnlineYearCheckout, liveFirstChildName } from "./online-year-checkout.ts";
import { precheckExpiredSession, siteReminderMetadata } from "../_shared/checkout-recovery.ts";

type Rows = Record<string, Record<string, unknown>[]>;
const TOKEN = "t".repeat(32);
const NOW = new Date("2026-12-01T15:00:00Z");

function fakeDb(rows: Rows, failTable?: string) {
  const from = (table: string) => {
    let data = [...(rows[table] ?? [])];
    const done = () => (table === failTable ? { data: null, error: { message: "boom" } } : { data, error: null });
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { data = data.filter((r) => r[c] === v); return q; },
      ilike: (c: string, v: string) => { const want = v.replace(/\\(.)/g, "$1").toLowerCase(); data = data.filter((r) => String(r[c]).toLowerCase() === want); return q; },
      gt: (c: string, v: string) => { data = data.filter((r) => String(r[c]) > v); return q; },
      order: () => q,
      limit: (n: number) => { data = data.slice(0, n); return q; },
      maybeSingle: () => Promise.resolve(table === failTable ? done() : { data: data[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => Promise.resolve(done()).then(res),
    };
    return q;
  };
  return { from };
}

function fakeStripe(opts: { prices?: string[]; promo?: Record<string, unknown>; active?: string[]; listFails?: boolean } = {}) {
  const created: Record<string, unknown>[] = [];
  const keys = opts.prices ?? ["online_year_sprouts_first_child", "online_year_sprouts_sibling", "online_year_seedlings_first_child", "online_year_seedlings_sibling"];
  return {
    created,
    stripe: {
      prices: {
        list: (p: { lookup_keys: string[] }) =>
          Promise.resolve({ data: p.lookup_keys.filter((k) => keys.includes(k)).map((k) => ({ id: `price_${k}`, lookup_key: k })) }),
      },
      promotionCodes: {
        retrieve: (id: string) => Promise.resolve(opts.promo ?? { id, active: true, coupon: { id: "coupon_print_only" } }),
        list: (q: { code: string }) => {
          if (opts.listFails) return Promise.reject(new Error("stripe down"));
          const hit = (opts.active ?? []).find((c) => c.toLowerCase() === q.code.toLowerCase());
          return Promise.resolve({ data: hit ? [{ id: `promo_${hit}`, code: hit }] : [] });
        },
      },
    },
    createSession: (params: Record<string, unknown>) => { created.push(params); return Promise.resolve({ id: "cs_test_1", url: "https://checkout.stripe.com/c/x" }); },
  };
}

const req = (preview = true) => new Request("https://x/", { method: "POST", headers: preview ? { "x-online-year-preview": TOKEN } : {} });
const env = (m: Record<string, string> = {}) => (k: string) => ({ ONLINE_YEAR_PREVIEW_TOKEN: TOKEN, ...m })[k];
const body = (over: Record<string, unknown> = {}) => ({
  lookup_key: "online_year_cart", band: "sprouts", email: "Mom@Example.com", country: "us", child_names: ["Ava", "Ben"], agree: true, ...over,
});

async function run(over: Record<string, unknown> = {}, rows: Rows = {}, opts: { preview?: boolean; env?: Record<string, string>; prices?: string[]; e2e?: boolean } = {}) {
  const s = fakeStripe({ prices: opts.prices });
  const res = await handleOnlineYearCheckout(req(opts.preview ?? true), body(over), {
    stripe: s.stripe, db: fakeDb(rows), cors: {}, createSession: s.createSession as never, env: env(opts.env), now: () => NOW,
    ...(opts.e2e ? { e2e: { buyerEmail: "hello@edeninstitute.health", metadataKey: "e2e_test" } } : {}),
  });
  return { status: res.status, json: await res.json(), created: s.created };
}

const LIVE: Rows = {
  online_year_parents: [{ id: "p1", email: "mom@example.com" }],
  online_year_licenses: [
    { parent_id: "p1", band: "sprouts", kind: "first_child", status: "active", child_name: "Ava", ends_at: "2027-06-01T00:00:00Z" },
    { parent_id: "p1", band: "seedlings", kind: "first_child", status: "active", child_name: "Dee", ends_at: "2026-11-01T00:00:00Z" },
  ],
};

Deno.test("dark: 404 without the preview header, as if the path did not exist", async () => {
  const r = await run({}, {}, { preview: false });
  assertEquals(r.status, 404);
  assertEquals(r.created.length, 0);
});

Deno.test("launch switch opens it without the header", async () => {
  const r = await run({}, {}, { preview: false, env: { ONLINE_YEAR_ENABLED: "true" } });
  assertEquals(r.status, 200);
});

Deno.test("a new family: $149 + $29, email locked, billing address required, approved submit line, metadata for OY3", async () => {
  const r = await run();
  assertEquals(r.status, 200);
  const p = r.created[0] as Record<string, any>;
  assertEquals(p.line_items, [{ price: "price_online_year_sprouts_first_child", quantity: 1 }, { price: "price_online_year_sprouts_sibling", quantity: 1 }]);
  assertEquals(p.customer_email, "Mom@Example.com");
  assertEquals(p.billing_address_collection, "required");
  assertEquals(p.automatic_tax, { enabled: true });
  assertEquals(p.custom_text.submit.message, "All sales final on digital products. No automatic renewal: we'll email you before your year ends.");
  // Stripe's promotion-code box shows when no credit came from the link (2026-11-28, the print-shop rule).
  assertEquals(p.allow_promotion_codes, true);
  assertEquals(p.metadata.lookup_key, "online_year_cart");
  assertEquals(p.metadata.oy_band, "sprouts");
  assertEquals(p.metadata.oy_country, "US");
  assertEquals([p.metadata.oy_child_1, p.metadata.oy_kind_1, p.metadata.oy_child_2, p.metadata.oy_kind_2], ["Ava", "first_child", "Ben", "sibling"]);
  assertEquals(p.payment_intent_data.metadata, p.metadata);
  assert(String(p.success_url).startsWith("https://edeninstitute.health/online-year/thank-you"));
});

Deno.test("a family with a live Sprouts year (email in any case): siblings only, $29 each", async () => {
  const r = await run({ child_names: ["Ben", "Cal"] }, LIVE);
  const p = r.created[0] as Record<string, any>;
  assertEquals(p.line_items, [{ price: "price_online_year_sprouts_sibling", quantity: 2 }]);
});

Deno.test("an ENDED first-child year does not count: Seedlings is $149 again", async () => {
  const r = await run({ band: "seedlings", child_names: ["Eve"] }, LIVE);
  const p = r.created[0] as Record<string, any>;
  assertEquals(p.line_items, [{ price: "price_online_year_seedlings_first_child", quantity: 1 }]);
  assertEquals(await liveFirstChildName(fakeDb(LIVE), "MOM@example.com", "sprouts", NOW), "Ava");
});

// The approved order-page error lines (2026-11-25, "After checkout + order-page errors"), word for word.
const GENERIC = "Something went wrong. Please refresh the page and try again.";
const BAD_NAME = "Please type just your child's first name or nickname, using letters only.";
const SAME_NAME = "You typed the same name twice. Please give each child their own name or nickname.";
const BAD_EMAIL = "Please check your email address. It's how you'll sign in.";
const TOO_MANY = "For a family this size, email hello@edeninstitute.health and we'll set it up for you.";
const NOT_READY = "Checkout isn't quite ready. Please try again shortly, or email hello@edeninstitute.health.";

Deno.test("refusals before any Stripe session: each with its approved line, the rest with the generic line", async () => {
  for (const [over, code, line] of [
    [{ agree: false }, "OY_AGREEMENT_REQUIRED", GENERIC],
    [{ agree: "true" }, "OY_AGREEMENT_REQUIRED", GENERIC],
    [{ country: "GB" }, "OY_COUNTRY", GENERIC],
    [{ country: undefined }, "OY_COUNTRY", GENERIC],
    [{ email: "not-an-email" }, "OY_EMAIL", BAD_EMAIL],
    [{ email: "" }, "OY_EMAIL", BAD_EMAIL],
    [{ band: "kit" }, "OY_UNKNOWN_BAND", GENERIC],
    [{ child_names: ["Ava", "ava"] }, "OY_DUPLICATE_CHILD_NAME", SAME_NAME],
    [{ child_names: ["Ava", "B3n"] }, "OY_BAD_CHILD_NAME", BAD_NAME],
    [{ child_names: ["<b>"] }, "OY_BAD_CHILD_NAME", BAD_NAME],
    [{ child_names: Array.from({ length: 11 }, (_, i) => `Kid${"abcdefghijk"[i]}`) }, "OY_TOO_MANY_CHILDREN", TOO_MANY],
    [{ child_names: [] }, "OY_NO_CHILDREN", GENERIC],
  ] as [Record<string, unknown>, string, string][]) {
    const r = await run(over);
    assertEquals([r.status, r.json.code, r.json.error], [400, code, line], JSON.stringify(over));
    assertEquals(r.created.length, 0);
  }
});

Deno.test("a missing live price refuses the whole cart (503), never sells part of it", async () => {
  const r = await run({}, {}, { prices: ["online_year_sprouts_first_child"] });
  assertEquals([r.status, r.json.code, r.json.error], [503, "OY_NOT_CONFIGURED", NOT_READY]);
  assertEquals(r.created.length, 0);
});

Deno.test("E2E twin: inline test prices, buyer forced to hello@, stamped e2e_test", async () => {
  const r = await run({}, {}, { e2e: true });
  const p = r.created[0] as Record<string, any>;
  assertEquals(p.customer_email, "hello@edeninstitute.health");
  assertEquals(p.metadata.e2e_test, "true");
  assertEquals(p.line_items[0].price_data.unit_amount, 14900);
  assertEquals(p.line_items[1].price_data.unit_amount, 2900);
  assertEquals(p.line_items[0].price_data.product_data.name, "E2E TEST: Eden's Table Online Year: Sprouts (K-2), first child");
});

Deno.test("a read error fails closed (no session)", async () => {
  const s = fakeStripe();
  let threw = false;
  try {
    await handleOnlineYearCheckout(req(), body(), { stripe: s.stripe, db: fakeDb({}, "online_year_parents"), cors: {}, createSession: s.createSession as never, env: env(), now: () => NOW });
  } catch { threw = true; }
  assert(threw);
  assertEquals(s.created.length, 0);
});

Deno.test("a link code that is no live Stripe code is not applied; Stripe's code box is offered instead", async () => {
  const r = await run({ promo_code: "EDENGIFT10" }, { starter_credits: [] });
  const p = r.created[0] as Record<string, any>;
  assertEquals(p.discounts, undefined);
  assertEquals(p.allow_promotion_codes, true);
});

// 2026-11-30 (deep audit area 9): a partner's link pre-applies her code, the print shop's rule.
async function runPromo(code: string, opts: { active?: string[]; listFails?: boolean; refuseDiscount?: boolean } = {}) {
  const s = fakeStripe({ active: opts.active, listFails: opts.listFails });
  const tries: Record<string, any>[] = [];
  const createSession = (params: Record<string, any>) => {
    tries.push(structuredClone(params));
    if (opts.refuseDiscount && params.discounts) return Promise.reject(new Error("This coupon cannot be applied to these line items"));
    return Promise.resolve({ id: "cs_test_1", url: "https://checkout.stripe.com/c/x" });
  };
  const res = await handleOnlineYearCheckout(req(), body({ promo_code: code }), {
    stripe: s.stripe, db: fakeDb({ starter_credits: [] }), cors: {}, createSession: createSession as never, env: env(), now: () => NOW,
  });
  return { status: res.status, tries };
}

Deno.test("a partner's link code (LIZ10) is pre-applied and recorded, with no code box beside it", async () => {
  const r = await runPromo("LIZ10", { active: ["LIZ10"] });
  assertEquals(r.status, 200);
  const p = r.tries.at(-1)!;
  assertEquals(p.discounts, [{ promotion_code: "promo_LIZ10" }]);
  assertEquals(p.allow_promotion_codes, undefined);
  assertEquals(p.metadata.affiliate_promo_code, "LIZ10");
  assertEquals(p.metadata.affiliate_promo_id, "promo_LIZ10");
  assertEquals(p.payment_intent_data.metadata.affiliate_promo_code, "LIZ10");
});

Deno.test("a Stripe lookup failure leaves Stripe's code box (never blocks the order)", async () => {
  const r = await runPromo("LIZ10", { listFails: true });
  assertEquals(r.status, 200);
  assertEquals(r.tries.at(-1)!.discounts, undefined);
  assertEquals(r.tries.at(-1)!.allow_promotion_codes, true);
});

Deno.test("a link code Stripe refuses on these items is dropped and the order opens with the code box", async () => {
  const r = await runPromo("BOOKONLY10", { active: ["BOOKONLY10"], refuseDiscount: true });
  assertEquals(r.status, 200);
  assertEquals(r.tries.length, 2);
  assertEquals(r.tries[1].discounts, undefined);
  assertEquals(r.tries[1].allow_promotion_codes, true);
  assertEquals(r.tries[1].metadata.affiliate_promo_code, undefined);
});

Deno.test("a Starter credit comes off the first child's Online Year (2026-11-28: the band's coupon covers it), with no code box beside it", async () => {
  Deno.env.set("STRIPE_STARTER_PRINT_CREDIT_COUPON_SPROUTS", "coupon_print_only");
  try {
    const rows: Rows = { starter_credits: [{ id: "c1", code: "EDEN-S-ABC123", email: "mom@example.com", stripe_customer_id: null, stripe_promotion_code_id: "promo_1", amount_cents: 3900, issued_at: "2026-11-01", redeemed_at: null, deactivated_at: null, deactivated_reason: null }] };
    const r = await run({ promo_code: "EDEN-S-ABC123" }, rows);
    assertEquals(r.status, 200);
    const p = r.created[0] as Record<string, any>;
    assertEquals(p.discounts, [{ promotion_code: "promo_1" }]);
    assertEquals(p.allow_promotion_codes, undefined);
    assertEquals(p.metadata.starter_credit_code, "EDEN-S-ABC123");
  } finally {
    Deno.env.delete("STRIPE_STARTER_PRINT_CREDIT_COUPON_SPROUTS");
  }
});

// 2026-11-30 (Lane 2): the order page's one-reminder box. index.ts hands the handler
// siteReminderMetadata as extraMetadata; a yes must reach the session metadata, and an abandoned
// Online Year session carrying it must pass the expiry precheck (it used to skip as no_promotional_consent).
async function runWithReminder(over: Record<string, unknown>) {
  const s = fakeStripe();
  const res = await handleOnlineYearCheckout(req(), body(over), {
    stripe: s.stripe, db: fakeDb({}), cors: {}, createSession: s.createSession as never, env: env(), now: () => NOW,
    extraMetadata: (b: Record<string, unknown>) => siteReminderMetadata(b),
  });
  return { status: res.status, p: s.created[0] as Record<string, any> };
}

function expired(metadata: Record<string, string>, promotions: string | null = null) {
  return {
    metadata,
    customer_email: "Mom@Example.com",
    customer_details: null,
    consent: promotions ? { promotions } : null,
    after_expiration: { recovery: { url: "https://pay.edeninstitute.health/c/pay/cs_live_x" } },
  } as never;
}

Deno.test("reminder box ticked: reminder_consent reaches the metadata (and the PaymentIntent's) and the expiry precheck passes", async () => {
  const r = await runWithReminder({ reminder_consent: true });
  assertEquals(r.status, 200);
  assertEquals(r.p.metadata.reminder_consent, "true");
  assertEquals(r.p.metadata.lookup_key, "online_year_cart");
  assertEquals(r.p.payment_intent_data.metadata.reminder_consent, "true");
  const pre = precheckExpiredSession(expired(r.p.metadata));
  assertEquals(pre.ok, true);
});

Deno.test("reminder box left alone: no consent in metadata, the precheck still skips (no reminder without a yes)", async () => {
  const r = await runWithReminder({});
  assertEquals(r.status, 200);
  assertEquals(r.p.metadata.reminder_consent, undefined);
  const pre = precheckExpiredSession(expired(r.p.metadata));
  assertEquals(pre.ok, false);
  assertEquals((pre as { reason: string }).reason, "no_promotional_consent");
});

Deno.test("an explicit 'no' on Stripe's own box beats a ticked site box", async () => {
  const r = await runWithReminder({ reminder_consent: true });
  const pre = precheckExpiredSession(expired(r.p.metadata, "opt_out"));
  assertEquals(pre.ok, false);
});
