/**
 * The order summary in the book buy step (2026-12-28, Camila's tap "Build it").
 * The step used to ask for an email without saying what was being bought or what
 * it cost. Names and prices come from the page's own edition list (one source, the
 * same numbers the buttons show); shipping is the formula create-checkout charges.
 *
 * Returns null when any part is unknown: no summary is better than a wrong one.
 * Tax is not known until Stripe has the address, so the total says "before tax".
 */
import { printShippingCents } from "../../supabase/functions/_shared/print-pricing";

/** What the page sells: SKU to the name and price printed next to its button. */
export type BookCatalog = Record<string, { name: string; cents: number }>;

export interface BookOrderSummary {
  lines: { label: string; cents: number }[];
  /** Null for a PDF: nothing ships. */
  shippingCents: number | null;
  totalCents: number;
}

export function bookOrderSummary(
  order: { kind: "print"; items: { sku: string; qty: number }[] } | { kind: "digital"; sku: string },
  catalog: BookCatalog | undefined,
): BookOrderSummary | null {
  if (!catalog) return null;
  const items = order.kind === "print" ? order.items : [{ sku: order.sku, qty: 1 }];
  if (items.length === 0) return null;
  const lines: BookOrderSummary["lines"] = [];
  for (const { sku, qty } of items) {
    const entry = catalog[sku];
    if (!entry) return null;
    lines.push({ label: qty > 1 ? `${entry.name} x ${qty}` : entry.name, cents: entry.cents * qty });
  }
  const shippingCents = order.kind === "print" ? printShippingCents(items) : null;
  if (order.kind === "print" && shippingCents == null) return null;
  return { lines, shippingCents, totalCents: lines.reduce((n, l) => n + l.cents, 0) + (shippingCents ?? 0) };
}

export function dollars(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
