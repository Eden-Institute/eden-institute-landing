// guide-checkout: the Deep-Dive Guide's email path into Stripe. The rules and their history
// are in ./handler.ts (split out 2026-12-20 so the tests can run it without a server).
import { handleGuideCheckout } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;

Deno.serve((req) => handleGuideCheckout(req, { supabaseUrl: SUPABASE_URL }));
