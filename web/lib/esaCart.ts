// web/lib/esaCart.ts
//
// The scholarship-program cart (West Virginia Hope, Camila 2026-12-14: "a cart page ... where there's
// an add to cart and a view ... a way to add 2 email addresses"). Pure rules: what can be added, what
// it costs, and how the cart splits into payments. The page is web/components/islands/EsaCart.tsx; the
// second address is handled in supabase/functions/_shared/order-copy.ts.
//
// THE PROGRAM'S ADDRESS (Hope's email of 2026-12-16, thread 1a242e9da53c7d85): the program's copy of every
// order email goes to exactly ESA_CART_PROGRAM_EMAIL. The page shows it and nobody types it; the server
// pins the same address (order-copy.ts ESA_CART_COPY_TO) and ignores whatever copy_email a request sends.
// esaCart.test.tsx holds the two equal.
//
// HOW HOPE BUYS (Lane 4, 2026-12-14, from Hope's own documents; quotes in the ESA tracker's last section):
//   - Its TheoPay browser extension reads the page where the cart's items are displayed, so the cart page
//     shows every item's name, amount and price as plain text.
//   - Over $75 its fulfillment team places the order by hand; at $75 or less the family pays with a
//     one-time card good for that one cart. So ONE CART IS ONE PAYMENT (canAdd below): printed books, a
//     Starter Unit and an Online Year are separate checkouts here, and they may not share a cart.
//
// Amounts here are for display. create-checkout prices every payment again from Stripe, and
// esaCart.test.ts holds these numbers equal to the server's own constants.
//
// SWITCHES:
//   ESA_CART_OPEN   false = the page shows the cart but no real order can be started. Camila flips it.
//                   OPEN since 2026-12-18 ~17:2x CT (Camila's L2 tap "Open it now", after #937's test purchase passed).
//                   The page stays noindex, in no sitemap and linked from nowhere: Hope gets the one URL.
//   ESA_CART_KINDS  which kinds are offered. "print" is ON: Hope confirmed in writing on 2026-12-16
//                   (thread 1a242e9da53c7d85) that our print-to-order printed books are not drop-shipping.
// Copy rules: no em dashes, none of the listed health words (esaStates.ts), and nothing that says
// the program approved us.

import { likelyNeedsGround, printShippingCents, splitVolumeTierPooled } from "../../supabase/functions/_shared/print-pricing";

export const ESA_CART_OPEN = true;
export const ESA_CART_CODE = "WV";
export const ESA_CART_URL = "https://edeninstitute.health/esa/west-virginia-cart";
export const ESA_CART_STORAGE = "eden_esa_cart_wv";
/** Where the program's copy of every order email goes. Display only: the server pins its own copy. */
export const ESA_CART_PROGRAM_EMAIL = "wvorders@studentfirsttech.com";

export type EsaCartKind = "print" | "starter" | "online_year";
export const ESA_CART_KINDS: readonly EsaCartKind[] = ["print", "starter", "online_year"];
export type EsaCartBand = "sprouts" | "seedlings";

export interface EsaCartProduct {
  id: string;
  kind: EsaCartKind;
  band: EsaCartBand;
  name: string;
  note: string;
  cents: number;
  maxQty: number;
  /** An extra notebook, sold only with its band's set (create-checkout refuses it alone). */
  addOn?: true;
}

export const ESA_CART_PRODUCTS: readonly EsaCartProduct[] = (["sprouts", "seedlings"] as const).flatMap((band) => {
  const label = band === "sprouts" ? "Sprouts (K-2)" : "Seedlings (3-5)";
  return [
    { id: `${band}_print_set`, kind: "print", band, name: `${label} Printed Curriculum Set`, note: "Teacher's Guide, Student Notebook and Read-Aloud Storybook, all 36 weeks. Shipping is added in the cart.", cents: 24900, maxQty: 2 },
    { id: `${band}_nb_print`, kind: "print", band, name: `${label} Extra Student Notebook`, note: "One write-in notebook for one child. Add it with the printed set for the same grades.", cents: 3999, maxQty: 5, addOn: true },
    { id: `${band}_starter_unit`, kind: "starter", band, name: `${label} 9-Week Starter Unit`, note: "Weeks 1 to 9 as files to download and print.", cents: 3900, maxQty: 1 },
    { id: `online_year_${band}`, kind: "online_year", band, name: `${label} Online Year`, note: "All 36 weeks, read online for 12 months, for one child. $149, or $29 when your family already has one in the same grade band.", cents: 14900, maxQty: 10 },
  ] as EsaCartProduct[];
});

export const ONLINE_YEAR_SIBLING_CENTS = 2900;

export type EsaCartState = Record<string, number>;

export function esaCartProduct(id: string): EsaCartProduct | undefined {
  return ESA_CART_PRODUCTS.find((p) => p.id === id);
}

export function offeredProducts(kinds: readonly EsaCartKind[] = ESA_CART_KINDS): EsaCartProduct[] {
  return ESA_CART_PRODUCTS.filter((p) => kinds.includes(p.kind));
}

/** Whole numbers within each product's limit; zero removes the line. */
export function setQty(cart: EsaCartState, id: string, qty: number): EsaCartState {
  const p = esaCartProduct(id);
  if (!p) return cart;
  const n = Number.isFinite(qty) ? Math.min(p.maxQty, Math.max(0, Math.floor(qty))) : 0;
  const { [id]: _drop, ...rest } = cart;
  return n > 0 ? { ...rest, [id]: n } : rest;
}

/** A saved cart, cleaned: unknown or no-longer-offered lines are dropped and amounts are capped. */
export function readCart(raw: string | null, kinds: readonly EsaCartKind[] = ESA_CART_KINDS): EsaCartState {
  try {
    const v = JSON.parse(raw ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return offeredProducts(kinds).reduce<EsaCartState>((c, p) => {
      const next = typeof v[p.id] === "number" ? setQty(c, p.id, v[p.id]) : c;
      return planPayments(next).length > 1 ? c : next;
    }, {});
  } catch {
    return {};
  }
}

export const cartCount = (cart: EsaCartState): number => Object.values(cart).reduce((a, b) => a + b, 0);

export interface EsaPayment {
  /** Stable name of this payment, used in ?paid= when Stripe sends the buyer back. */
  key: string;
  kind: EsaCartKind;
  band: EsaCartBand;
  title: string;
  lines: { id: string; name: string; qty: number; cents: number }[];
  shippingCents: number;
  totalCents: number;
  /** Print only: what create-checkout is asked for (both sets become the cheaper both-years set). */
  items?: { sku: string; qty: number }[];
  /** Why this payment cannot be started yet, in words the buyer can act on. */
  problem?: string;
}

const BOTH_SETS_CENTS = 42900;
const NB_VOLUME = { volumeCents: 3200, volumeMinQty: 6 };

function printPayment(key: string, band: EsaCartBand, title: string, sets: EsaPayment["lines"], setItems: { sku: string; qty: number }[], nbs: { id: string; qty: number }[]): EsaPayment {
  const split = splitVolumeTierPooled(nbs.map((n) => ({ key: n.id, qty: n.qty, baseCents: 3999, ...NB_VOLUME })));
  const lines = [
    ...sets,
    ...nbs.map((n) => ({ id: n.id, name: esaCartProduct(n.id)!.name, qty: n.qty, cents: (split.get(n.id) ?? []).reduce((t, p) => t + p.qty * p.unitCents, 0) })),
  ];
  const items = [...setItems, ...nbs.map((n) => ({ sku: n.id, qty: n.qty }))];
  const shippingCents = printShippingCents(items) ?? 0;
  const problem = !setItems.length
    ? "Extra notebooks are sold with the printed set for the same grades. Please add the set, or email hello@edeninstitute.health if this family already has it."
    : likelyNeedsGround(items)
    ? "This is too heavy for one regular parcel. Please email hello@edeninstitute.health and we will set the order up with you."
    : undefined;
  return { key, kind: "print", band, title, lines, shippingCents, totalCents: lines.reduce((t, l) => t + l.cents, 0) + shippingCents, items, ...(problem ? { problem } : {}) };
}

/** The cart as the payments it takes, printed books first, Online Year last. */
export function planPayments(cart: EsaCartState): EsaPayment[] {
  const q = (id: string) => cart[id] ?? 0;
  const line = (id: string) => ({ id, name: esaCartProduct(id)!.name, qty: q(id), cents: esaCartProduct(id)!.cents * q(id) });
  const nbs = (bands: EsaCartBand[]) => bands.map((b) => ({ id: `${b}_nb_print`, qty: q(`${b}_nb_print`) })).filter((n) => n.qty > 0);
  const out: EsaPayment[] = [];

  if (q("sprouts_print_set") === 1 && q("seedlings_print_set") === 1) {
    // Anyone buying both on /books pays the both-years price, so this cart must too.
    out.push(printPayment("print_both", "sprouts", "Printed books",
      [{ id: "both_bands_print_set", name: "Sprouts and Seedlings Printed Curriculum Sets", qty: 1, cents: BOTH_SETS_CENTS }],
      [{ sku: "both_bands_print_set", qty: 1 }], nbs(["sprouts", "seedlings"])));
  } else {
    for (const band of ["sprouts", "seedlings"] as const) {
      const set = `${band}_print_set`;
      if (!q(set) && !q(`${band}_nb_print`)) continue;
      out.push(printPayment(`print_${band}`, band, `Printed books, ${band === "sprouts" ? "Sprouts" : "Seedlings"}`,
        q(set) ? [line(set)] : [], q(set) ? [{ sku: set, qty: q(set) }] : [], nbs([band])));
    }
  }
  for (const band of ["sprouts", "seedlings"] as const) {
    const id = `${band}_starter_unit`;
    if (q(id)) out.push({ key: `starter_${band}`, kind: "starter", band, title: "Starter Unit download", lines: [line(id)], shippingCents: 0, totalCents: line(id).cents });
  }
  for (const band of ["sprouts", "seedlings"] as const) {
    const id = `online_year_${band}`;
    const n = q(id);
    if (!n) continue;
    const cents = 14900 + ONLINE_YEAR_SIBLING_CENTS * (n - 1);
    out.push({ key: id, kind: "online_year", band, title: "Online Year", lines: [{ ...line(id), cents }], shippingCents: 0, totalCents: cents });
  }
  return out;
}

/** May this product join the cart? Only if the whole cart is still one payment. */
export function canAdd(cart: EsaCartState, id: string): boolean {
  return planPayments(setQty(cart, id, (cart[id] ?? 0) + 1)).length <= 1;
}

/** The cart without the lines a finished payment covered. */
export function afterPaid(cart: EsaCartState, key: string): EsaCartState {
  const p = planPayments(cart).find((x) => x.key === key);
  if (!p) return cart;
  const ids = p.key === "print_both" ? ["sprouts_print_set", "seedlings_print_set", ...p.lines.map((l) => l.id)] : p.lines.map((l) => l.id);
  return ids.reduce((c, id) => setQty(c, id, 0), cart);
}

export interface EsaCheckoutForm {
  familyName: string;
  familyEmail: string;
  /** One name per child, per Online Year payment key. */
  childNames: Record<string, string[]>;
  agree: boolean;
}

/**
 * The create-checkout request for one payment. copy_email is the pinned program address: the server
 * ignores it for this cart and uses its own, but sending it keeps a server that predates the pin working.
 */
export function checkoutBody(p: EsaPayment, form: EsaCheckoutForm): Record<string, unknown> {
  const common = {
    esa_cart: ESA_CART_CODE,
    esa_payment: p.key,
    family_name: form.familyName.trim(),
    email: form.familyEmail.trim(),
    copy_email: ESA_CART_PROGRAM_EMAIL,
    success_url: `${ESA_CART_URL}?paid=${p.key}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${ESA_CART_URL}?cancelled=${p.key}`,
  };
  if (p.kind === "print") return { ...common, print_shop: true, items: p.items, sms_consent: false };
  if (p.kind === "starter") return { ...common, lookup_key: `${p.band}_starter_unit` };
  return { ...common, lookup_key: "online_year_cart", band: p.band, country: "US", child_names: (form.childNames[p.key] ?? []).map((n) => n.trim()), agree: form.agree === true };
}
