// web/lib/cyberMondayDeal.ts
//
// The Cyber Monday deal (Camila 2026-11-28: "it's not Black Friday but it's cyber Monday"; taps "Everything",
// "EDEN15", "Yes, through Dec 15", banner on "Every shop page"). The code is a live Stripe promotion code:
// EDEN15 = promo_1UguPy2NWfYbCZT8mZzQcc30 on coupon JOf4wIWL (15% off, duration once, no applies_to = every
// product), expires_at 1797400799 = Tue 2026-12-15 23:59:59 America/Chicago. A family types it in Stripe's
// promotion code box. It does not stack with a Starter credit (Checkout takes one discount per order).
//
// The banner hides itself after the end: pages built after it leave it out, and a page built before it removes
// the banner in the browser once the clock passes ENDS_AT_MS (DealBanner.astro).

export const CYBER_MONDAY_DEAL = {
  code: "EDEN15",
  /** Same instant as the Stripe promotion code's expires_at (seconds 1797400799). */
  endsAtMs: 1797400799 * 1000,
  banner: "Cyber Monday deal: 15% off everything with code EDEN15, through December 15.",
} as const;

export function cyberMondayDealLive(nowMs: number = Date.now()): boolean {
  return nowMs <= CYBER_MONDAY_DEAL.endsAtMs;
}
