// guide-checkout: the Deep-Dive Guide's email path into Stripe. The rules and their history
// are in ./handler.ts (split out 2026-12-20 so the tests can run it without a server).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { enforceCheckoutRateLimit } from "../_shared/checkout-rate-limit.ts";
import { handleGuideCheckout } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Platform-set. If it were ever missing, the function still starts and behaves as before
// 2026-12-20 (create-checkout counts, no internal header) instead of failing to boot.
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY) : null;

Deno.serve((req) =>
  handleGuideCheckout(req, {
    supabaseUrl: SUPABASE_URL,
    // The shopper's own IP, counted here (2026-12-20); create-checkout then skips its count.
    ...(admin ? { rateLimit: (r: Request) => enforceCheckoutRateLimit(admin, r), internalSecret: SERVICE_ROLE_KEY } : {}),
  })
);
