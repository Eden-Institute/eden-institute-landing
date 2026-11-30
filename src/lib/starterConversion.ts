// The Starter thank-you pages' own "starter_unit_purchase" event (since 2026-09), now with the
// REAL amount (marketing audit 2026-11-27, section 5, fix 5; changed 2026-11-30).
//
// It used to fire at once with a fixed value of 39.0, so a Starter bought with a code (EDEN15,
// TESTER) reported $39 it never took, and a Stripe test-mode order counted as a sale. It now rides
// on reportGa4DigitalPurchaseOnce (src/lib/ga4DigitalPurchase.ts) through its onReported option:
// the value is the order row's amount paid after any code, minus tax, and every guard there
// applies (no test-mode session, nothing after Decline, nothing for a cancelled order, once per
// order per browser). The event name, category and label are unchanged, so older reports still
// line up.

import type { Ga4DigitalPurchaseParams } from "@/lib/ga4DigitalPurchase";

export type StarterBand = "sprouts" | "seedlings";

const NAMES: Record<StarterBand, string> = {
  sprouts: "Sprouts Starter Unit",
  seedlings: "Seedlings Starter Unit",
};

/** The starter_unit_purchase parameters for this band, from the real purchase parameters. Pure, for tests. */
export function starterUnitPurchaseParams(band: StarterBand, p: Ga4DigitalPurchaseParams) {
  const id = `${band}_starter_unit`;
  return {
    event_category: "conversion",
    event_label: id,
    value: p.value,
    currency: p.currency,
    transaction_id: p.transaction_id,
    items: [{ item_id: id, item_name: NAMES[band], price: p.value, quantity: 1 }],
  };
}

/** The onReported callback a Starter thank-you page passes to reportGa4DigitalPurchaseOnce. */
export function starterUnitPurchaseReporter(band: StarterBand) {
  return (p: Ga4DigitalPurchaseParams, gtag: (...args: unknown[]) => void): void => {
    gtag("event", "starter_unit_purchase", starterUnitPurchaseParams(band, p));
  };
}
