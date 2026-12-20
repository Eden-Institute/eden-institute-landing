// supabase/functions/_shared/internal-call.ts
//
// "This request comes from one of our own edge functions", for create-checkout's
// per-IP card-testing limit (2026-12-20).
//
// WHY. create-checkout counts requests per caller IP (_shared/checkout-rate-limit.ts,
// keyed on cf-connecting-ip). guide-checkout (the Deep-Dive email page's form, #987)
// calls create-checkout server to server, so the IP create-checkout sees is the edge
// runtime's outbound address, the same for every Deep-Dive email buyer. Ten form posts
// from anyone in ten minutes would lock every other email buyer out. Now guide-checkout
// counts the SHOPPER's IP itself (its incoming request carries it) and sends this header;
// create-checkout skips its own count only when the header proves the caller is ours.
//
// THE PROOF is the project's service-role key, which every edge function already holds
// as SUPABASE_SERVICE_ROLE_KEY and which a browser never has (same internal-secret
// pattern as the unsubscribe function's). Compared in constant time. No secret, or no
// header, or a wrong one = not internal, and the normal per-IP limit applies.
// The header is never sent by a browser and is not in any CORS allow-list.

import { timingSafeEqual } from "./timing-safe-equal.ts";

export const INTERNAL_CALL_HEADER = "x-eden-internal-call";

/** True only when the request carries the internal header and it equals `secret`. */
export function isInternalCall(req: Request, secret: string | null | undefined): boolean {
  const given = req.headers.get(INTERNAL_CALL_HEADER);
  return !!secret && !!given && timingSafeEqual(given, secret);
}
