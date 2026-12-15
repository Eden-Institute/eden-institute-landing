// The LIVE create-checkout's Wired cart is unchanged by the E2E twin work (punch 19cabe10, 2026-12-15). Boots the
// real create-checkout/index.ts (no E2E flag) with PostgREST and Stripe faked. Passes on the code before and after.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { baseRows, bootCreateCheckout, E2E_TOKEN, FAMILY_EMAIL, KIDS, PREVIEW_TOKEN } from "./wired-routing-harness.ts";

assertEquals((globalThis as { __EDEN_E2E__?: boolean }).__EDEN_E2E__, undefined, "this file must run without the E2E flag");
const h = await bootCreateCheckout("live");
const OPEN = { "x-wired-preview": PREVIEW_TOKEN };
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "live: dark Wired cart answers 404 not_found", ...opts, fn: async () => {
  h.reset();
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, product: "blueprint", child_ids: [KIDS[1]] });
  assertEquals([r.status, r.json.error, h.calls.length], [404, "not_found", 0]);
} });

Deno.test({ name: "live: an E2E token header changes nothing (no test key, no inline prices, no e2e_test)", ...opts, fn: async () => {
  h.reset();
  const r = await h.post(
    { lookup_key: "wired_cart", token: h.resultsToken, product: "family_map" },
    { ...OPEN, "x-eden-e2e": E2E_TOKEN },
  );
  assertEquals(r.status, 200);
  const f = h.lastSession()!;
  assertEquals(f.get("line_items[0][price]"), "price_live_wired_family_map");
  assertEquals(f.get("line_items[0][price_data][unit_amount]"), null);
  assertEquals(f.get("metadata[e2e_test]"), null);
  assertEquals(f.get("customer_email"), FAMILY_EMAIL);
  const create = h.calls.find((c) => c.url.pathname === "/v1/checkout/sessions")!;
  assertEquals(create.headers.get("authorization"), "Bearer sk_live_fake_never_used_in_e2e");
} });

Deno.test({ name: "live: Family Map for 7 children resolves the live lookup keys, family email, no e2e stamp", ...opts, fn: async () => {
  h.reset(baseRows(7));
  const r = await h.post({ lookup_key: "wired_cart", token: h.resultsToken, product: "family_map" }, OPEN);
  assertEquals(r.status, 200);
  const priceCalls = h.calls.filter((c) => c.url.pathname === "/v1/prices");
  assertEquals(priceCalls.length, 1);
  const f = h.lastSession()!;
  assertEquals(
    [f.get("line_items[0][price]"), f.get("line_items[0][quantity]"), f.get("line_items[1][price]"), f.get("line_items[1][quantity]")],
    ["price_live_wired_family_map", "1", "price_live_wired_extra_child", "2"],
  );
  assertEquals([f.get("customer_email"), f.get("metadata[email]"), f.get("metadata[e2e_test]")], [FAMILY_EMAIL, FAMILY_EMAIL, null]);
  assert(![...f.keys()].some((k) => k.includes("price_data")));
} });
