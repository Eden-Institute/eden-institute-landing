// Handler tests for the wired cart branch, with a fake PostgREST client and a fake Stripe.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

Deno.env.set("WIRED_LINK_SECRET", "test-secret-test-secret-test-secret-0123");
const { signWiredToken } = await import("../_shared/wired-token.ts");
const { handleWiredCheckout } = await import("./wired-checkout.ts");
const { heardAboutStripeField } = await import("../_shared/heard-about.ts");

const FAM = "11111111-1111-4111-8111-111111111111";
const K1 = "22222222-2222-4222-8222-222222222221";
const K2 = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const TEST_FAMILY_EMAIL = "hello+wiredtest@edeninstitute.health";

type Rows = Record<string, Record<string, unknown>[]>;

function fakeDb(rows: Rows) {
  const inserted: Record<string, unknown[]> = {};
  const updated: Record<string, unknown[]> = {};
  const from = (table: string) => {
    let data = [...(rows[table] ?? [])];
    let mode: "select" | "insert" | "update" = "select";
    let payload: unknown = null;
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { data = data.filter((r) => r[c] === v); return q; },
      is: (c: string, v: unknown) => { data = data.filter((r) => (r[c] ?? null) === v); return q; },
      in: (c: string, vs: unknown[]) => { data = data.filter((r) => vs.includes(r[c])); return q; },
      gte: (c: string, v: string) => { data = data.filter((r) => String(r[c]) >= v); return q; },
      order: () => q,
      limit: () => q,
      insert: (p: unknown) => { mode = "insert"; payload = p; (inserted[table] ??= []).push(p); return q; },
      update: (p: unknown) => { mode = "update"; payload = p; (updated[table] ??= []).push(p); return q; },
      maybeSingle: () => Promise.resolve({ data: data[0] ?? null, error: null }),
      single: () => Promise.resolve(mode === "insert" ? { data: { id: "pend-1", ...(payload as object) }, error: null } : { data: data[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => res({ data, error: null }),
    };
    return q;
  };
  return { from, inserted, updated };
}

function fakeStripe(available = ["wired_blueprint", "wired_family_map", "wired_family_map_upgrade", "wired_extra_child"]) {
  return { prices: { list: (a: { lookup_keys: string[] }) => Promise.resolve({ data: a.lookup_keys.filter((k) => available.includes(k)).map((k) => ({ id: `price_${k}`, lookup_key: k })) }) } };
}

const baseRows = (): Rows => ({
  wired_families: [{ id: FAM, email: "mom@example.com", first_name: "Ann" }],
  wired_children: [
    { id: K1, family_id: FAM, nickname: "A", unlocked_via: "free", removed_at: null, created_at: "1" },
    { id: K2, family_id: FAM, nickname: "B", unlocked_via: null, removed_at: null, created_at: "2" },
  ],
  wired_buyers: [],
  wired_unlocks: [],
});

async function run(body: Record<string, unknown>, opts: { rows?: Rows; open?: boolean; stripe?: unknown; e2e?: boolean; realFamily?: boolean } = {}) {
  const rows = opts.rows ?? baseRows();
  // The E2E twin sells only to internal test families; give the fixture family an internal address unless a test
  // asks for the real-family case.
  if (opts.e2e && !opts.realFamily) rows.wired_families = rows.wired_families.map((f) => ({ ...f, email: TEST_FAMILY_EMAIL }));
  const db = fakeDb(rows);
  let params: Record<string, unknown> | null = null;
  const res = await handleWiredCheckout(new Request("https://x/create-checkout", { method: "POST" }), body, {
    stripe: opts.stripe ?? fakeStripe(),
    db,
    cors: {},
    createSession: (p) => { params = p as unknown as Record<string, unknown>; return Promise.resolve({ id: "cs_test_1", url: "https://checkout.stripe.com/x" }); },
    extraMetadata: () => ({ attr_utm_source: "qa" }),
    env: (k) => (k === "WIRED_ENABLED" ? (opts.open === false ? undefined : "true") : undefined),
    now: () => new Date("2026-11-19T18:00:00Z"),
    ...(opts.e2e ? { e2e: { buyerEmail: "hello@edeninstitute.health", metadataKey: "e2e_test" } } : {}),
  });
  return { status: res.status, body: await res.json(), db, params: params as Record<string, unknown> | null };
}

const token = await signWiredToken({ familyId: FAM, purpose: "results" });

Deno.test("dark: 404 like every wired function", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [K2] }, { open: false });
  assertEquals(r.status, 404);
});

Deno.test("a bad token never reaches Stripe", async () => {
  const r = await run({ token: token + "x", product: "blueprint", child_ids: [K2] });
  assertEquals([r.status, r.body.code, r.params], [401, "WIRED_TOKEN_INVALID", null]);
});

Deno.test("a child from another family is refused", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [OTHER] });
  assertEquals([r.status, r.body.code, r.params], [403, "WIRED_NOT_YOUR_CHILD", null]);
});

Deno.test("Blueprint: pending row first, only its id + product in metadata, promo off, Customer always", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [K2] });
  assertEquals(r.status, 200);
  const pend = r.db.inserted.wired_pending_checkouts[0] as Record<string, unknown>;
  assertEquals([pend.product, pend.child_ids, pend.quiz_year, pend.extra_children], ["blueprint", [K2], 2026, 0]);
  const p = r.params!;
  assertEquals(p.line_items, [{ price: "price_wired_blueprint", quantity: 1 }]);
  assertEquals(p.customer_creation, "always");
  assertEquals(p.allow_promotion_codes, undefined);
  assertEquals(p.discounts, undefined);
  // Cart recovery on (the wired reminder, 2026-11-20): Stripe's recovery link, never with promo codes.
  assertEquals(p.after_expiration, { recovery: { enabled: true, allow_promotion_codes: false } });
  assertEquals((p.consent_collection as Record<string, string>).promotions, "auto");
  const md = p.metadata as Record<string, string>;
  assertEquals([md.lookup_key, md.wired_pending_id, md.wired_product, md.wired_extra_children, md.attr_utm_source], ["wired_cart", "pend-1", "blueprint", "0", "qa"]);
  assertEquals(md.wired_child_ids, undefined);
  assertEquals((r.db.updated.wired_pending_checkouts[0] as Record<string, unknown>).stripe_session_id, "cs_test_1");
});

Deno.test("the optional 'How did you hear about us?' pick rides on the Wired session (audit sec 5, fix 1)", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [K2] });
  assertEquals(r.status, 200);
  const fields = r.params!.custom_fields as Array<Record<string, unknown>>;
  assertEquals(fields, [heardAboutStripeField()]);
  assertEquals(fields[0].optional, true);
});

Deno.test("Family Map with no child_ids covers every child on the results page", async () => {
  const r = await run({ token, product: "family_map" });
  assertEquals(r.status, 200);
  assertEquals((r.db.inserted.wired_pending_checkouts[0] as Record<string, unknown>).child_ids, [K1, K2]);
});

Deno.test("the later $28 upgrade needs a same-year, unrefunded Blueprint", async () => {
  const none = await run({ token, product: "family_map_upgrade" });
  assertEquals([none.status, none.body.code], [409, "WIRED_UPGRADE_NEEDS_BLUEPRINT"]);
  const rows = baseRows();
  rows.wired_buyers = [{ family_id: FAM, quiz_year: 2025, product: "blueprint", refunded_at: null, disputed_at: null }];
  const lastYear = await run({ token, product: "family_map_upgrade" }, { rows });
  assertEquals(lastYear.status, 409);
  rows.wired_buyers = [{ family_id: FAM, quiz_year: 2026, product: "blueprint", refunded_at: null, disputed_at: "2026-11-01" }];
  assertEquals((await run({ token, product: "family_map_upgrade" }, { rows })).status, 409);
  rows.wired_buyers = [{ family_id: FAM, quiz_year: 2026, product: "blueprint", refunded_at: null, disputed_at: null }];
  const ok = await run({ token, product: "family_map_upgrade" }, { rows });
  assertEquals(ok.status, 200);
  assertEquals(ok.params!.line_items, [{ price: "price_wired_family_map_upgrade", quantity: 1 }]);
});

Deno.test("never sells what she already owns this quiz year", async () => {
  const rows = baseRows();
  rows.wired_unlocks = [{ family_id: FAM, child_id: K2, product: "blueprint", granted_at: "2026-09-01T00:00:00Z" }];
  assertEquals((await run({ token, product: "blueprint", child_ids: [K2] }, { rows })).body.code, "WIRED_ALREADY_OWNED");
  rows.wired_unlocks = [{ family_id: FAM, child_id: K2, product: "blueprint", granted_at: "2026-05-01T00:00:00Z" }]; // last quiz year
  assertEquals((await run({ token, product: "blueprint", child_ids: [K2] }, { rows })).status, 200);
  rows.wired_buyers = [{ family_id: FAM, quiz_year: 2026, product: "family_map", refunded_at: null, disputed_at: null }];
  assertEquals((await run({ token, product: "family_map" }, { rows })).body.code, "WIRED_ALREADY_OWNED");
});

Deno.test("a missing Stripe price refuses the whole cart", async () => {
  const r = await run({ token, product: "blueprint_upgrade" }, { stripe: fakeStripe(["wired_blueprint"]) });
  assertEquals([r.status, r.body.code, r.params], [503, "WIRED_NOT_CONFIGURED", null]);
});
// ── The create-checkout-e2e twin (punch 19cabe10, 2026-12-15) ──
// The live amounts are WIRED_PRICE_CENTS (_shared/wired-checkout.ts), checked against the live Stripe prices on
// 2026-12-15: wired_blueprint 1900, wired_family_map 4700, wired_family_map_upgrade 2800, wired_extra_child 1000.
const noStripe = { prices: { list: () => { throw new Error("the E2E twin must never resolve live lookup keys"); } } };
type PriceLine = { quantity: number; price_data: { unit_amount: number; currency: string; tax_behavior: string; product_data: { name: string; tax_code: string } } };
const amounts = (p: Record<string, unknown>) => (p.line_items as PriceLine[]).map((l) => [l.price_data.unit_amount, l.quantity]);

Deno.test("E2E: each cart shape gets inline TEST prices at the live amounts", async () => {
  const many = baseRows();
  for (let i = 3; i <= 7; i++) many.wired_children.push({ id: `22222222-2222-4222-8222-22222222222${i}`, family_id: FAM, nickname: `K${i}`, unlocked_via: null, removed_at: null, created_at: String(i) });
  const withBlueprint = baseRows();
  withBlueprint.wired_buyers = [{ family_id: FAM, quiz_year: 2026, product: "blueprint", refunded_at: null, disputed_at: null }];
  const cases: [string, Record<string, unknown>, Rows, number[][]][] = [
    ["blueprint", { product: "blueprint", child_ids: [K2] }, baseRows(), [[1900, 1]]],
    ["family_map", { product: "family_map" }, baseRows(), [[4700, 1]]],
    ["family_map x7", { product: "family_map" }, many, [[4700, 1], [1000, 2]]],
    ["blueprint_upgrade", { product: "blueprint_upgrade", child_ids: [K1] }, baseRows(), [[1900, 1], [2800, 1]]],
    ["family_map_upgrade", { product: "family_map_upgrade" }, withBlueprint, [[2800, 1]]],
  ];
  for (const [label, body, rows, want] of cases) {
    const r = await run({ token, ...body }, { rows, e2e: true, stripe: noStripe });
    assertEquals(r.status, 200, label);
    assertEquals(amounts(r.params!), want, label);
    for (const l of r.params!.line_items as PriceLine[]) {
      assertEquals([l.price_data.currency, l.price_data.tax_behavior, l.price_data.product_data.tax_code], ["usd", "exclusive", "txcd_10302000"], label);
      assertEquals(l.price_data.product_data.name.startsWith("E2E TEST: "), true, label);
    }
  }
});

Deno.test("E2E: buyer forced to hello@, session + PaymentIntent stamped e2e_test, everything else as live", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [K2], reminder_consent: true }, { e2e: true, stripe: noStripe });
  assertEquals(r.status, 200);
  const p = r.params!;
  assertEquals(p.customer_email, "hello@edeninstitute.health");
  const md = p.metadata as Record<string, string>;
  assertEquals([md.email, md.e2e_test, md.lookup_key, md.wired_pending_id, md.wired_product], ["hello@edeninstitute.health", "true", "wired_cart", "pend-1", "blueprint"]);
  assertEquals((p.payment_intent_data as { metadata: Record<string, string> }).metadata.e2e_test, "true");
  assertEquals([p.customer_creation, p.allow_promotion_codes, p.success_url], ["always", undefined, "https://edeninstitute.health/wired/results?paid={CHECKOUT_SESSION_ID}"]);
  assertEquals(r.db.inserted.wired_pending_checkouts.length, 1);
});

Deno.test("E2E: the twin still obeys the dark gate and every pre-Stripe check", async () => {
  assertEquals((await run({ token, product: "blueprint", child_ids: [K2] }, { open: false, e2e: true, stripe: noStripe })).status, 404);
  const bad = await run({ token: token + "x", product: "blueprint", child_ids: [K2] }, { e2e: true, stripe: noStripe });
  assertEquals([bad.status, bad.body.code, bad.params], [401, "WIRED_TOKEN_INVALID", null]);
  const up = await run({ token, product: "family_map_upgrade" }, { e2e: true, stripe: noStripe });
  assertEquals([up.status, up.body.code, up.params], [409, "WIRED_UPGRADE_NEEDS_BLUEPRINT", null]);
});

Deno.test("live (no e2e): no inline prices, no e2e_test, the family's own email", async () => {
  const r = await run({ token, product: "blueprint", child_ids: [K2] });
  const p = r.params!;
  assertEquals(p.line_items, [{ price: "price_wired_blueprint", quantity: 1 }]);
  assertEquals(p.customer_email, "mom@example.com");
  assertEquals((p.metadata as Record<string, string>).e2e_test, undefined);
});

Deno.test("E2E: a real family's results link is refused before any write or Stripe call", async () => {
  for (const email of ["mom@example.com", "Hello@EdenInstitute.health.evil.com", "", null]) {
    const rows = baseRows();
    rows.wired_families = [{ id: FAM, email, first_name: "Ann" }];
    const r = await run({ token, product: "blueprint", child_ids: [K2] }, { rows, e2e: true, realFamily: true, stripe: noStripe });
    assertEquals([r.status, r.body.code, r.params], [403, "WIRED_E2E_NOT_INTERNAL", null], String(email));
    assertEquals([r.db.inserted, r.db.updated], [{}, {}], String(email));
  }
  // Case and spaces do not matter: an internal address in capitals is still internal.
  const rows = baseRows();
  rows.wired_families = [{ id: FAM, email: "  Hello+WiredTest@EdenInstitute.Health ", first_name: "Ann" }];
  assertEquals((await run({ token, product: "blueprint", child_ids: [K2] }, { rows, e2e: true, realFamily: true, stripe: noStripe })).status, 200);
});

Deno.test("live (no e2e): a real family with an outside address still buys as before", async () => {
  const r = await run({ token, product: "family_map" });
  assertEquals(r.status, 200);
  assertEquals(r.params!.customer_email, "mom@example.com");
});

// 2026-12-15 (Wired results link hole, round 2): a one-child link buys only a Blueprint for its own child, and every
// refusal to it is the same line (never the cart size, a too-many-children note, or what the family already owns).
Deno.test("a one-child link: a Blueprint for its own child only; anything family-wide gets one refusal that reveals nothing", async () => {
  const one = await signWiredToken({ familyId: FAM, purpose: "results", childId: K2 });
  const ok = await run({ token: one, product: "blueprint", child_ids: [K2] });
  assertEquals(ok.status, 200);
  assertEquals((ok.db.inserted.wired_pending_checkouts[0] as Record<string, unknown>).child_ids, [K2]);
  const refused = [
    await run({ token: one, product: "family_map" }),                         // would cover every child
    await run({ token: one, product: "family_map", child_ids: [K2] }),
    await run({ token: one, product: "blueprint_upgrade", child_ids: [K2] }),
    await run({ token: one, product: "family_map_upgrade" }),
    await run({ token: one, product: "blueprint", child_ids: [K1] }),          // another child
    await run({ token: one, product: "blueprint", child_ids: [K2, K1] }),
  ];
  // what she already owns: a Family Map this year, or this child's Blueprint, answers the same line
  const rows = baseRows();
  rows.wired_buyers = [{ family_id: FAM, quiz_year: 2026, product: "family_map", refunded_at: null, disputed_at: null }];
  refused.push(await run({ token: one, product: "blueprint", child_ids: [K2] }, { rows }));
  const rows2 = baseRows();
  rows2.wired_unlocks = [{ family_id: FAM, child_id: K2, product: "blueprint", granted_at: "2026-09-01T00:00:00Z" }];
  refused.push(await run({ token: one, product: "blueprint", child_ids: [K2] }, { rows: rows2 }));
  for (const r of refused) {
    assertEquals([r.status, r.body.code, r.body.error], [403, "WIRED_FAMILY_LINK_NEEDED", "To buy this, open the private link we emailed you."]);
    assertEquals(r.params, null, "never reaches Stripe");
    assertEquals(r.db.inserted.wired_pending_checkouts, undefined);
  }
  // her family link is unchanged
  assertEquals((await run({ token, product: "family_map" })).status, 200);
});
