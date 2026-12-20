// deno test --no-lock --allow-env --allow-net --allow-read supabase/functions/_shared/internal-call.test.ts
//
// create-checkout skips its per-IP card-testing count only for a call that proves it is
// ours (2026-12-20, guide-checkout). Everything else keeps the normal limit.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { INTERNAL_CALL_HEADER, isInternalCall } from "./internal-call.ts";

const req = (h?: string) =>
  new Request("https://x.example/functions/v1/create-checkout", {
    method: "POST",
    headers: h === undefined ? {} : { [INTERNAL_CALL_HEADER]: h },
  });

Deno.test("isInternalCall: only the exact secret counts", () => {
  assertEquals(isInternalCall(req("s3cret-key"), "s3cret-key"), true);
  assertEquals(isInternalCall(req("s3cret-kez"), "s3cret-key"), false);
  assertEquals(isInternalCall(req("s3cret"), "s3cret-key"), false);
  assertEquals(isInternalCall(req(""), "s3cret-key"), false);
  assertEquals(isInternalCall(req(), "s3cret-key"), false);
});

Deno.test("isInternalCall: no secret configured means nobody is internal", () => {
  assertEquals(isInternalCall(req(""), ""), false);
  assertEquals(isInternalCall(req("anything"), undefined), false);
  assertEquals(isInternalCall(req("anything"), null), false);
});

Deno.test("create-checkout skips its IP count only behind isInternalCall with the service-role key", async () => {
  const src = await Deno.readTextFile(new URL("../create-checkout/index.ts", import.meta.url));
  const flat = src.replace(/\s+/g, " ");
  assert(
    flat.includes(
      'const rl = isInternalCall(req, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ? { allowed: true } : await enforceCheckoutRateLimit(admin(), req)',
    ),
    "the limiter call must stay, gated only by isInternalCall",
  );
  assertEquals(src.split("enforceCheckoutRateLimit(").length - 1, 1, "one limiter call site");
  // Never offered to browsers: not in the CORS allow-list.
  assert(!/Access-Control-Allow-Headers[^\n]*x-eden-internal-call/.test(src));
});
