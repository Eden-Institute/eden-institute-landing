// The create-checkout-e2e twin reaches the Wired cart (punch 19cabe10, 2026-12-15). Boots the REAL twin
// (create-checkout-e2e/index.ts -> create-checkout/index.ts with the E2E flag) with PostgREST and Stripe faked.
// Before this change every wired_cart request to the twin got 400 "The E2E checkout serves the print shop only".
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { baseRows, bootCreateCheckout, E2E_TOKEN, FAM, FAMILY_EMAIL, KIDS, PREVIEW_TOKEN, TEST_FAMILY_EMAIL } from "./wired-routing-harness.ts";

const h = await bootCreateCheckout("e2e");
const E2E = { "x-eden-e2e": E2E_TOKEN };
const OPEN = { ...E2E, "x-wired-preview": PREVIEW_TOKEN };
const opts = { sanitizeOps: false, sanitizeResources: false };

type Line = { unit_amount: string; quantity: string; name: string; tax_code: string; tax_behavior: string; price: string | null };
function lines(f: URLSearchParams): Line[] {
  const out: Line[] = [];
  for (let i = 0; f.has(`line_items[${i}][quantity]`); i++) {
    const p = `line_items[${i}]`;
    out.push({
      unit_amount: f.get(`${p}[price_data][unit_amount]`) ?? "",
      quantity: f.get(`${p}[quantity]`) ?? "",
      name: f.get(`${p}[price_data][product_data][name]`) ?? "",
      tax_code: f.get(`${p}[price_data][product_data][tax_code]`) ?? "",
      tax_behavior: f.get(`${p}[price_data][tax_behavior]`) ?? "",
      price: f.get(`${p}[price]`),
    });
  }
  return out;
}

async function buy(body: Record<string, unknown>, rows = baseRows(2, TEST_FAMILY_EMAIL)) {
  h.reset(rows);
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, ...body }, OPEN);
  return { ...r, form: h.lastSession() };
}

function assertE2eSession(form: URLSearchParams | null) {
  assert(form, "a Stripe Checkout Session was created");
  assertEquals(form.get("customer_email"), "hello@edeninstitute.health");
  assertEquals(form.get("metadata[email]"), "hello@edeninstitute.health");
  assertEquals(form.get("metadata[e2e_test]"), "true");
  assertEquals(form.get("payment_intent_data[metadata][e2e_test]"), "true");
  assertEquals(form.get("metadata[lookup_key]"), "wired_cart");
  assertEquals(form.get("metadata[wired_pending_id]"), "pend-e2e-1");
  // No live lookup keys are ever resolved on the TEST key, and the TEST key is the one used.
  assertEquals(h.calls.filter((c) => c.url.pathname === "/v1/prices").length, 0);
  const create = h.calls.find((c) => c.url.pathname === "/v1/checkout/sessions")!;
  assertEquals(create.headers.get("authorization"), "Bearer sk_test_fake");
}

Deno.test({ name: "twin: no E2E token, no checkout (404), exactly as before", ...opts, fn: async () => {
  h.reset();
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, product: "blueprint", child_ids: [KIDS[1]] }, { "x-wired-preview": PREVIEW_TOKEN });
  assertEquals([r.status, h.calls.length], [404, 0]);
} });

Deno.test({ name: "twin: the WIRED_ENABLED gate is NOT bypassed (dark + no preview pass = not_found)", ...opts, fn: async () => {
  h.reset();
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, product: "blueprint", child_ids: [KIDS[1]] }, E2E);
  assertEquals([r.status, r.json.error, h.calls.length], [404, "not_found", 0]);
} });

Deno.test({ name: "twin: wired_cart reaches the Wired branch (a bad results token is the Wired refusal, not the print-only one)", ...opts, fn: async () => {
  h.reset();
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken + "x", product: "blueprint", child_ids: [KIDS[1]] }, OPEN);
  assertEquals([r.status, r.json.code], [401, "WIRED_TOKEN_INVALID"]);
} });

Deno.test({ name: "twin: Blueprint = one inline TEST price of 1900, buyer forced to hello@, stamped e2e_test", ...opts, fn: async () => {
  const r = await buy({ product: "blueprint", child_ids: [KIDS[1]] });
  assertEquals(r.status, 200);
  assertEquals(r.json.session_id, "cs_test_wired_1");
  assertE2eSession(r.form);
  assertEquals(lines(r.form!), [
    { unit_amount: "1900", quantity: "1", name: "E2E TEST: Learner Blueprint (Fearfully & Wonderfully Wired)", tax_code: "txcd_10302000", tax_behavior: "exclusive", price: null },
  ]);
  assertEquals(r.form!.get("metadata[wired_product]"), "blueprint");
  // The pending row is written for the real family, so the webhook grants against real rows.
  const pend = h.rows.wired_pending_checkouts[0];
  assertEquals([pend.family_id, pend.product, pend.child_ids], [FAM, "blueprint", [KIDS[1]]]);
  assert(!JSON.stringify([...r.form!.values()]).includes(TEST_FAMILY_EMAIL), "the family's own address never reaches the test session");
} });

Deno.test({ name: "twin: Family Map for 2 children = 4700", ...opts, fn: async () => {
  const r = await buy({ product: "family_map" });
  assertEquals(r.status, 200);
  assertE2eSession(r.form);
  assertEquals(lines(r.form!).map((l) => [l.unit_amount, l.quantity]), [["4700", "1"]]);
  assertEquals(h.rows.wired_pending_checkouts[0].child_ids, KIDS.slice(0, 2));
} });

Deno.test({ name: "twin: Family Map for 7 children = 4700 + 2 x 1000 extra child", ...opts, fn: async () => {
  const r = await buy({ product: "family_map" }, baseRows(7, TEST_FAMILY_EMAIL));
  assertEquals(r.status, 200);
  assertE2eSession(r.form);
  assertEquals(lines(r.form!).map((l) => [l.unit_amount, l.quantity, l.name]), [
    ["4700", "1", "E2E TEST: Family Learning Map (Fearfully & Wonderfully Wired)"],
    ["1000", "2", "E2E TEST: Family Map extra child (Fearfully & Wonderfully Wired)"],
  ]);
  assertEquals(r.form!.get("metadata[wired_extra_children]"), "2");
} });

Deno.test({ name: "twin: Blueprint + upgrade in one cart = 1900 + 2800", ...opts, fn: async () => {
  const r = await buy({ product: "blueprint_upgrade", child_ids: [KIDS[0]] });
  assertEquals(r.status, 200);
  assertE2eSession(r.form);
  assertEquals(lines(r.form!).map((l) => [l.unit_amount, l.quantity]), [["1900", "1"], ["2800", "1"]]);
} });

Deno.test({ name: "twin: the later $28 upgrade = 2800, and still needs a same-year Blueprint", ...opts, fn: async () => {
  const none = await buy({ product: "family_map_upgrade" });
  assertEquals([none.status, none.json.code, none.form], [409, "WIRED_UPGRADE_NEEDS_BLUEPRINT", null]);
  const rows = baseRows(2, TEST_FAMILY_EMAIL);
  rows.wired_buyers = [{ family_id: FAM, product: "blueprint", refunded_at: null, disputed_at: null }];
  const r = await buy({ product: "family_map_upgrade" }, rows);
  assertEquals(r.status, 200);
  assertE2eSession(r.form);
  assertEquals(lines(r.form!).map((l) => [l.unit_amount, l.quantity]), [["2800", "1"]]);
} });

Deno.test({ name: "twin: still refuses every cart it does not serve", ...opts, fn: async () => {
  h.reset();
  const r = await h.post({ lookup_key: "deep_dive_guide" }, OPEN);
  assertEquals([r.status, r.json.error], [400, "The E2E checkout serves the print shop only"]);
} });

Deno.test({ name: "twin: a REAL family's results link is refused (403) with nothing written and no Stripe call", ...opts, fn: async () => {
  h.reset(baseRows(2, FAMILY_EMAIL));
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, product: "blueprint", child_ids: [KIDS[1]] }, OPEN);
  assertEquals([r.status, r.json.code], [403, "WIRED_E2E_NOT_INTERNAL"]);
  assertEquals(h.calls.filter((c) => c.method !== "GET").length, 0);
  assertEquals(h.calls.filter((c) => c.url.hostname === "api.stripe.com").length, 0);
  assertEquals(h.rows.wired_pending_checkouts, []);
} });
