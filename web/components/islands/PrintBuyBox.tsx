// web/components/islands/PrintBuyBox.tsx
//
// Client island for /books: the printed Sprouts curriculum, sold as one set
// (Teacher's Guide + Student Notebook + Read-Aloud), printed to order and
// shipped by Lulu. Founder decision 2026-09-10: the books are not sold
// separately.
//
// PRICE COMES FROM THE DATABASE, never from this file. The island reads the
// print_products_public view, which only lists products whose row is complete
// (price, Stripe Price id, shipping tier). If the set is not finished being
// configured it is simply not offered, rather than shown at a price the
// checkout would then refuse.
//
// BANDS (2026-09-23). One box per band: `band="sprouts"` (the default, and
// exactly the box it always was) or `band="seedlings"`, which sells the
// Seedlings set and, since 2026-09-24, its own extra-notebook option
// (seedlings_nb_print). An extra notebook whose row is not in
// print_products_public yet (no Stripe Price) is simply not offered; the set
// still sells. A band whose set is not in
// print_products_public yet (no Stripe Price, no shipping tier, or its Lulu
// files not in) shows "coming soon" instead of a button. Mirror of
// LULU_PRODUCTS in supabase/functions/_shared/lulu-config.ts.
//
// 2026-09-26 (founder): extra notebooks go up to 100 per order, $39.99 each for
// the first 5 and the volume price ($32) from the 6th, shown here with the SAME
// splitVolumeTierPooled the checkout and the receipt use (prices from the view;
// in the bundle the first 5 are counted across both bands). Shipping is the
// cart formula that covers Lulu's cost (printShippingCents, the same one
// create-checkout charges), shown before checkout, and a heavy parcel shows a
// "ships by ground" note (likelyNeedsGround). And
// `band="both"`: the Sprouts and Seedlings sets together (both_bands_print_set),
// with extra notebooks for either band. Its row is inactive until its Stripe
// Price exists, so until then the box says "coming soon".
//
// Deliberately smaller than PreorderBuyBox: no founding counter, no ship-window
// disclaimer (these ship in days, not months), no credit codes. It keeps the
// SMS consent checkbox (default UNCHECKED, TCPA) because the shipped and
// delivered texts are worth having. Its label must name every text the order
// flow sends to a consenting buyer (order_received_sms, shipped_sms,
// delivered_sms in _shared/order-messages.ts): the A2P campaign's opt-in
// description quotes it, and a reviewer reads it against the samples.
//
// Copy rule: no em dashes.

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getFbAttribution } from "@/lib/fbAttribution";
import { getCheckoutAttribution } from "@/lib/attribution";
import { usMobileE164 } from "../../lib/smsPhone";
import { partnerPromoBody, partnerPromoCode } from "../../lib/partnerPromo";
import { centsToValue, pinTrack } from "@/lib/pinterestTag";
import { trackCta } from "@/lib/trackCta";
import PayOverTime from "./PayOverTime";
import CheckoutContact, { EMPTY_CHECKOUT_CONTACT, ReminderOnlyBox, checkoutContactBody, contactEmailMissing, type CheckoutContactValue } from "./CheckoutContact";
import ShipToForm, { type ShipToDraft } from "./ShipToForm";
import { checkShipTo } from "../../../supabase/functions/_shared/ship-address";
import { likelyNeedsGround, printShippingCents, splitVolumeTierPooled } from "../../../supabase/functions/_shared/print-pricing";
// Dated offers (supabase/functions/_shared/sale-offers.ts). The FPEA 2027 convention
// offer comes in as the `offer` prop (/fpea only). Without it, the box shows the
// site-wide sale whose window is open (Back-to-School Week 2027: free shipping and
// the band's Starter Unit), and outside every sale week it is exactly as before.
import {
  FPEA_OFFER_ID,
  activeSiteSale,
  giftBandsForSkus,
  giftStarterPhrase,
  saleOfferById,
} from "../../../supabase/functions/_shared/sale-offers";

interface PrintProduct {
  sku: string;
  name: string;
  retail_price_cents: number;
  shipping_tier_cents: number;
  /** Volume tier (2026-09-26). Null when the row has none, or before the migration. */
  volume_price_cents?: number | null;
  volume_min_qty?: number | null;
}

/** Per-order caps. Mirror _shared/lulu-config.ts; the edge function is the gate. */
const MAX_QTY: Record<string, number> = {
  sprouts_print_set: 2,
  sprouts_nb_print: 100,
  seedlings_print_set: 2,
  seedlings_nb_print: 100,
  both_bands_print_set: 2,
};

export type PrintBand = "sprouts" | "seedlings" | "both";

/** Per band: the set SKU, the extra-notebook SKUs (with their labels), and display names. */
const BAND_CONFIG: Record<PrintBand, { setSku: string; nbSkus: { sku: string; label: string }[]; bandName: string; parts: string[] }> = {
  sprouts: { setSku: "sprouts_print_set", nbSkus: [{ sku: "sprouts_nb_print", label: "Extra Student Notebooks for siblings" }], bandName: "Sprouts", parts: [] },
  seedlings: { setSku: "seedlings_print_set", nbSkus: [{ sku: "seedlings_nb_print", label: "Extra Student Notebooks for siblings" }], bandName: "Seedlings", parts: [] },
  both: {
    setSku: "both_bands_print_set",
    nbSkus: [
      { sku: "sprouts_nb_print", label: "Extra Sprouts Student Notebooks" },
      { sku: "seedlings_nb_print", label: "Extra Seedlings Student Notebooks" },
    ],
    bandName: "Sprouts and Seedlings",
    // Read only to show what the two sets cost bought separately.
    parts: ["sprouts_print_set", "seedlings_print_set"],
  },
};

/**
 * E2E test switch (2026-09-17). When this browser holds the E2E token in
 * localStorage, checkout goes to create-checkout-e2e: Stripe TEST mode, bought as
 * hello@, no Lulu print. Set it from the console on a test browser only:
 *   localStorage.setItem("eden_e2e_token", "<E2E_TEST_TOKEN>")
 * Without the key (every real shopper) nothing here changes.
 */
const E2E_STORAGE_KEY = "eden_e2e_token";
function readE2eToken(): string | null {
  try {
    return window.localStorage.getItem(E2E_STORAGE_KEY);
  } catch {
    return null;
  }
}

function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** 6 -> "6th", 21 -> "21st". */
function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

interface Props {
  cta: string;
  /** Which band's set this box sells. Defaults to Sprouts. */
  band?: PrintBand;
  /**
   * FPEA 2027 convention offer (/fpea only). Shipping shows and charges $0, the
   * gifted Starter is named, and the request carries `offer` so create-checkout
   * applies it (and refuses it outside the window). Omitted everywhere else.
   */
  offer?: typeof FPEA_OFFER_ID;
}

export default function PrintBuyBox({ cta, band = "sprouts", offer: pageOffer }: Props) {
  const { setSku: SET_SKU, nbSkus: NB_SKUS, bandName, parts: PART_SKUS } = BAND_CONFIG[band];
  const isSprouts = band === "sprouts";
  const isBoth = band === "both";
  const [product, setProduct] = useState<PrintProduct | null | undefined>(undefined);
  /** The extra-notebook products whose rows are complete; a missing one hides its option. */
  const [notebooks, setNotebooks] = useState<PrintProduct[]>([]);
  /** Both sets bought separately, in cents (band="both" only; null when unknown). */
  const [separateCents, setSeparateCents] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [nbQty, setNbQty] = useState<Record<string, number>>({});
  const [smsConsent, setSmsConsent] = useState(false);
  /** Email (required, 2026-12-06) + one-reminder consent (CheckoutContact). Heavy orders use the address form's email and show only the reminder box. */
  const [contact, setContact] = useState<CheckoutContactValue>(EMPTY_CHECKOUT_CONTACT);
  const [emailMissing, setEmailMissing] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  /** The number typed next to the SMS box; texts go to it (A2P: same form as the checkbox). */
  const [smsPhone, setSmsPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Heavy orders only: the street address, asked for here (see ShipToForm). */
  const [shipTo, setShipTo] = useState<ShipToDraft>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [e2eToken, setE2eToken] = useState<string | null>(null);
  // Site-wide sale (founder 2026-11-20, whole site): read once when the box mounts
  // (/books loads it client:only, so there is no server render to disagree with).
  // Only a sale with the print gift changes this box. No code, nothing to share.
  // create-checkout checks the window again and is the authority.
  const [siteSale] = useState(() => (pageOffer ? null : activeSiteSale(Date.now())));
  const sale = pageOffer ? saleOfferById(pageOffer) : siteSale && siteSale.printGift ? siteSale : null;
  /** The offer id this box sends, or undefined for the regular price. */
  const offer = sale?.id;

  useEffect(() => {
    setE2eToken(readE2eToken());
    const params = new URLSearchParams(window.location.search);
    // A return notice belongs to the box whose checkout it came from. Sprouts
    // returns carry no band param (as before); other bands add ?band=.
    const returnedBand = params.get("band") ?? "sprouts";
    // On /fpea every box names itself in ?item=, so a return reaches only its own box.
    const state = pageOffer
      ? (params.get("item") === `print-${band}` ? params.get("checkout") : null)
      : returnedBand === band ? params.get("checkout") : null;
    if (state === "cancelled") setNotice("No payment was taken. The set is still here whenever you are ready.");
    // ?checkout=success is the OLD return address (before /books/thank-you). Kept
    // so a stale tab or bookmark still reads as a success, not a blank page.
    if (state === "success") setNotice("Thank you. Your order is confirmed and your confirmation email is on its way.");

    (async () => {
      // The view is newer than the generated Supabase types, hence the cast.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      // The volume columns arrive with migration 20260926120000; before it, fall
      // back to the old column list so the box keeps selling at the flat price.
      const wanted = [SET_SKU, ...NB_SKUS.map((n) => n.sku), ...PART_SKUS];
      let res = await (supabase as any)
        .from("print_products_public")
        .select("sku, name, retail_price_cents, shipping_tier_cents, volume_price_cents, volume_min_qty")
        .in("sku", wanted);
      if (res.error) {
        res = await (supabase as any)
          .from("print_products_public")
          .select("sku, name, retail_price_cents, shipping_tier_cents")
          .in("sku", wanted);
      }
      if (res.error) {
        setLoadError("We could not load the set right now. Please refresh, or email hello@edeninstitute.health.");
        setProduct(null);
        return;
      }
      const rows = (res.data ?? []) as PrintProduct[];
      setProduct(rows.find((r) => r.sku === SET_SKU) ?? null);
      setNotebooks(NB_SKUS.map((n) => rows.find((r) => r.sku === n.sku)).filter((r): r is PrintProduct => !!r));
      const partRows = PART_SKUS.map((s) => rows.find((r) => r.sku === s));
      setSeparateCents(PART_SKUS.length && partRows.every(Boolean) ? partRows.reduce((n, r) => n + (r as PrintProduct).retail_price_cents, 0) : null);
    })();
  }, [band, SET_SKU]);

  const max = product ? MAX_QTY[product.sku] ?? 2 : 2;
  const qtyOf = (sku: string) => nbQty[sku] ?? 0;
  // The first 5 extra notebooks are counted across the whole order (both bands
  // in the bundle), exactly as create-checkout charges them.
  const nbSplits = splitVolumeTierPooled(notebooks.map((nb) => ({
    key: nb.sku,
    qty: qtyOf(nb.sku),
    baseCents: nb.retail_price_cents,
    volumeCents: nb.volume_price_cents,
    volumeMinQty: nb.volume_min_qty,
  })));
  const nbLineTotal = (nb: PrintProduct) => (nbSplits.get(nb.sku) ?? []).reduce((n, p) => n + p.qty * p.unitCents, 0);
  const nbCount = notebooks.reduce((n, nb) => n + qtyOf(nb.sku), 0);
  const subtotal = (product ? product.retail_price_cents * qty : 0) + notebooks.reduce((n, nb) => n + nbLineTotal(nb), 0);
  // One parcel. Shipping covers Lulu's cost for this exact cart (founder
  // 2026-09-26), the same formula create-checkout charges.
  const cartItems = product ? [{ sku: product.sku, qty }, ...notebooks.map((nb) => ({ sku: nb.sku, qty: qtyOf(nb.sku) }))] : [];
  // Offer: the whole order ships free (create-checkout charges the same 0).
  const shipping = offer ? 0 : product ? printShippingCents(cartItems) ?? product.shipping_tier_cents : 0;
  const shipsByGround = product ? likelyNeedsGround(cartItems) : false;

  function setNotebookQty(nb: PrintProduct, raw: number) {
    const cap = MAX_QTY[nb.sku] ?? 5;
    const n = Number.isFinite(raw) ? Math.min(cap, Math.max(0, Math.floor(raw))) : 0;
    setNbQty((prev) => ({ ...prev, [nb.sku]: n }));
  }

  async function startCheckout() {
    if (!product) return;
    // A ticked text box needs the number it is for.
    const smsPhoneE164 = smsConsent ? usMobileE164(smsPhone) : null;
    if (smsConsent && !smsPhoneE164) {
      setError("Please add your 10-digit mobile number for text updates, or untick the text box.");
      return;
    }
    // The email comes first (2026-12-06), before Stripe, so a cart left unpaid can
    // get its one reminder. A heavy order's address form asks for it instead.
    if (!shipsByGround && contactEmailMissing(contact)) {
      setError(null);
      setEmailMissing(true);
      emailRef.current?.focus();
      return;
    }
    setEmailMissing(false);
    // Heavy orders ship by ground: check the street address before anything else.
    let shipToBody: Record<string, unknown> = {};
    let heavyEmail = "";
    if (shipsByGround) {
      const check = checkShipTo(shipTo);
      if (!check.ok) {
        setError((check as { message: string }).message);
        return;
      }
      shipToBody = { ship_to: check.value };
      heavyEmail = check.value.email ?? "";
    }
    // Pinterest addtocart, on the click and BEFORE the await: the redirect to
    // Stripe below can cut off anything queued after it. Value is the "Total
    // before tax" this box shows, the same basis the checkout event reports.
    const chosen = notebooks.filter((nb) => qtyOf(nb.sku) > 0);
    pinTrack("addtocart", {
      value: centsToValue(subtotal + shipping),
      currency: "USD",
      order_quantity: qty + nbCount,
      line_items: [
        { product_id: product.sku, product_name: product.name, product_price: centsToValue(product.retail_price_cents), product_quantity: qty },
        ...chosen.map((nb) => ({
          product_id: nb.sku,
          product_name: nb.name,
          product_price: centsToValue(Math.round(nbLineTotal(nb) / qtyOf(nb.sku))),
          product_quantity: qtyOf(nb.sku),
        })),
      ],
    });
    // Funnel moment: one checkout-start per create-checkout invoke (the founder
    // dashboard's "Checkout starts" counts only this event, not the button's data-cta).
    trackCta("checkout-start", { lookupKey: product.sku });
    setLoading(true);
    setError(null);
    try {
      const { data, error: fnError } = await supabase.functions.invoke(e2eToken ? "create-checkout-e2e" : "create-checkout", {
        ...(e2eToken ? { headers: { "x-eden-e2e": e2eToken } } : {}),
        body: {
          ...getFbAttribution(), attribution: getCheckoutAttribution(),
          // Email + one-reminder consent. A heavy order's email is its ship-to email
          // (checkShipTo requires it), so its reminder yes rides with that address.
          ...(shipsByGround
            ? checkoutContactBody({ email: heavyEmail, remind: contact.remind })
            : checkoutContactBody(contact)),
          print_shop: true,
          items: [
            { sku: product.sku, qty },
            ...chosen.map((nb) => ({ sku: nb.sku, qty: qtyOf(nb.sku) })),
          ],
          sms_consent: smsConsent,
          ...(smsPhoneE164 ? { sms_phone: smsPhoneE164 } : {}),
          ...shipToBody,
          ...(offer ? { offer } : {}),
          // A partner's ?promo= code (this visit), never with an offer (2026-11-17, no stacking).
          ...partnerPromoBody(partnerPromoCode(), offer),
          success_url: isSprouts
            ? "https://edeninstitute.health/books/thank-you?session_id={CHECKOUT_SESSION_ID}"
            : `https://edeninstitute.health/books/thank-you?band=${band}&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: pageOffer
            ? `https://edeninstitute.health/fpea?checkout=cancelled&item=print-${band}#print-${band}`
            : isSprouts
            ? "https://edeninstitute.health/books?checkout=cancelled"
            : `https://edeninstitute.health/books?checkout=cancelled&band=${band}#${band}`,
        },
      });
      if (fnError) {
        // supabase-js wraps non-2xx in FunctionsHttpError with the body on context.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ctx = (fnError as any)?.context;
        let detail: { error?: string; code?: string; sku?: string } | null = null;
        try {
          detail = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
        } catch {
          detail = null;
        }
        if (detail?.code === "PRINT_SHOP_NOT_LIVE") {
          throw new Error("Checkout for the printed set is paused for a moment. Please email hello@edeninstitute.health and I will get your order in.");
        }
        if (!isSprouts && detail?.code === "PRINT_SHOP_NOT_CONFIGURED" && detail.sku && NB_SKUS.some((n) => n.sku === detail.sku)) {
          // Only an extra notebook is not ready: drop that option, keep the set on sale.
          setNotebooks((prev) => prev.filter((nb) => nb.sku !== detail.sku));
          setNbQty((prev) => ({ ...prev, [detail.sku as string]: 0 }));
          throw new Error("Extra notebooks are not available just yet. Your set can still be ordered on its own.");
        }
        if (!isSprouts && detail?.code === "PRINT_SHOP_NOT_CONFIGURED") {
          // The page listed the set but a file or setting went missing since.
          setProduct(null);
          setLoading(false);
          return;
        }
        if (detail?.code === "SMS_PHONE_INVALID") {
          setError(detail.error ?? "Please check the mobile number for text updates.");
          setLoading(false);
          return;
        }
        if (detail?.code === "PRINT_ADDRESS_NEEDS_STREET" || detail?.code === "PRINT_ADDRESS_REQUIRED") {
          // The server's own address check (same rules as above); show its words as they are.
          setError(detail.error ?? "Please check the shipping address.");
          setLoading(false);
          return;
        }
        throw new Error(detail?.error ?? fnError.message);
      }
      if (!data?.url) throw new Error("Checkout did not return a link.");
      window.location.href = data.url as string;
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? `We could not open checkout: ${err.message}`
          : "We could not open checkout. Please try again, or email hello@edeninstitute.health.",
      );
      setLoading(false);
    }
  }

  return (
    <div className="w-full rounded-lg p-5 md:p-6 bg-white border" style={{ borderColor: "hsl(var(--eden-gold) / 0.35)" }}>
      {e2eToken && (
        <p className="font-body text-sm mb-4 rounded-md px-4 py-3 font-bold" style={{ backgroundColor: "#fde68a", color: "#78350f" }} role="status">
          E2E TEST MODE: Stripe test checkout, fake cards only, nothing is printed.
        </p>
      )}
      {notice && (
        <p className="font-body text-sm mb-4 rounded-md px-4 py-3" style={{ backgroundColor: "hsl(var(--eden-cream))", color: "hsl(var(--eden-bark))" }}>
          {notice}
        </p>
      )}

      {product === undefined && <p className="font-body text-sm text-muted-foreground">Loading...</p>}
      {loadError && <p className="font-body text-sm" style={{ color: "hsl(var(--destructive))" }} role="alert">{loadError}</p>}
      {product === null && !loadError && isSprouts && (
        <p className="font-body text-sm text-muted-foreground">The printed set is not on sale yet.</p>
      )}
      {product === null && !loadError && !isSprouts && (
        <>
          <p className="font-serif text-lg font-bold" style={{ color: "hsl(var(--eden-forest))" }}>
            {isBoth ? "Sprouts and Seedlings Printed Curriculum Sets" : `${bandName} Printed Curriculum Set`}
          </p>
          <p className="font-body text-sm text-muted-foreground mt-1">
            {isBoth
              ? "Coming soon. Both printed years in one order is being set up now."
              : `Coming soon. The printed ${bandName} year is being set up with our print partner now.`}
          </p>
          <button
            type="button"
            disabled
            data-cta={cta}
            className="mt-5 inline-flex w-full items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-8 py-4 rounded-md opacity-60 cursor-not-allowed"
            style={{ backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" }}
          >
            Coming soon
          </button>
        </>
      )}

      {product && (
        <>
          <p className="font-serif text-lg font-bold" style={{ color: "hsl(var(--eden-forest))" }}>{product.name}</p>
          <p className="font-body text-sm text-muted-foreground mb-4">
            {isBoth
              ? "Both years: the Sprouts and the Seedlings Teacher's Guide, Student Notebook and Read-Aloud Storybook, in one parcel."
              : "Teacher's Guide, Student Notebook and Read-Aloud Storybook, together."}
          </p>
          {sale && (
            <p className="font-body text-sm mb-4 rounded-md px-3 py-2" style={{ backgroundColor: "hsl(var(--eden-cream))", color: "hsl(var(--eden-forest))" }}>
              {sale.copy.printBadgeLead}: free shipping, plus {giftStarterPhrase(giftBandsForSkus([product.sku]))} emailed to you right after you pay.
            </p>
          )}
          <p className="font-serif text-3xl font-bold" style={{ color: "hsl(var(--eden-bark))" }}>
            {isBoth && separateCents && separateCents > product.retail_price_cents && (
              <span className="text-lg font-normal line-through mr-2 text-muted-foreground">{money(separateCents)}</span>
            )}
            {money(product.retail_price_cents)}
          </p>
          {isBoth && separateCents && separateCents > product.retail_price_cents && (
            <p className="font-body text-sm mt-1" style={{ color: "hsl(var(--eden-forest))" }}>
              You save {money(separateCents - product.retail_price_cents)} on the two sets bought separately.
            </p>
          )}

          <label className="mt-4 flex items-center gap-3 font-body text-sm" style={{ color: "hsl(var(--eden-bark))" }}>
            <span>Sets</span>
            <select
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              className="rounded-md border px-2 py-1 bg-background"
              style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}
            >
              {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>

          {notebooks.map((nb) => {
            const label = NB_SKUS.find((n) => n.sku === nb.sku)?.label ?? "Extra Student Notebooks";
            const tiered = nb.volume_price_cents != null && nb.volume_min_qty != null && nb.volume_price_cents < nb.retail_price_cents;
            return (
              <div key={nb.sku} className="mt-3 font-body text-sm" style={{ color: "hsl(var(--eden-bark))" }}>
                <label className="flex items-center gap-3">
                  <span>
                    {label}, {money(nb.retail_price_cents)} each
                    {tiered ? `, ${money(nb.volume_price_cents as number)} each from the ${ordinal(nb.volume_min_qty as number)}${isBoth ? " (both years counted together)" : ""}` : ""}
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_QTY[nb.sku] ?? 5}
                    step={1}
                    value={qtyOf(nb.sku)}
                    onChange={(e) => setNotebookQty(nb, Number(e.target.value))}
                    aria-label={`${label}, how many`}
                    className="w-20 rounded-md border px-2 py-1 bg-background"
                    style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}
                  />
                </label>
                {tiered && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Up to {MAX_QTY[nb.sku] ?? 5} per order, printed and shipped in the same parcel as your set. Shipping for your whole order is shown below. Great for co-ops and big families.
                  </p>
                )}
              </div>
            );
          })}

          <div className="mt-4 font-body text-sm" style={{ color: "hsl(var(--eden-bark))" }}>
            <div className="flex justify-between"><span>{qty} × {isBoth ? "both sets" : "set"}</span><span>{money(product.retail_price_cents * qty)}</span></div>
            {notebooks.flatMap((nb) =>
              (nbSplits.get(nb.sku) ?? []).map((part) => (
                <div key={`${nb.sku}-${part.tier}`} className="flex justify-between">
                  <span>
                    {part.qty} × {isBoth ? (nb.sku.startsWith("seedlings") ? "extra Seedlings notebook" : "extra Sprouts notebook") : "extra notebook"}
                    {part.tier === "volume" ? ` at ${money(part.unitCents)}` : ""}
                  </span>
                  <span>{money(part.qty * part.unitCents)}</span>
                </div>
              )),
            )}
            <div className="flex justify-between"><span>Shipping (one parcel)</span><span>{offer ? "Free" : money(shipping)}</span></div>
            <div className="flex justify-between font-bold mt-1"><span>Total before tax</span><span>{money(subtotal + shipping)}</span></div>
          </div>
          {shipsByGround && (
            <>
              <p className="font-body text-xs mt-2 rounded-md px-3 py-2" style={{ backgroundColor: "hsl(var(--eden-cream))", color: "hsl(var(--eden-bark))" }} role="note">
                Larger orders ship by ground and need a street address (no PO boxes).
              </p>
              <ShipToForm value={shipTo} onChange={setShipTo} idPrefix={`shipto-${band}`} />
              <ReminderOnlyBox checked={contact.remind} onChange={(remind) => setContact({ ...contact, remind })} className="mt-2" />
            </>
          )}

          <PayOverTime amountCents={subtotal + shipping} className="mt-3" />

          {!shipsByGround && (
            <CheckoutContact
              value={contact}
              onChange={(v) => { setContact(v); if (emailMissing && !contactEmailMissing(v)) setEmailMissing(false); }}
              showError={emailMissing}
              emailRef={emailRef}
              className="mt-4"
            />
          )}

          <label htmlFor={`sms-phone-${band}`} className="mt-4 block font-body text-sm text-muted-foreground">
            Mobile number for text updates (optional)
          </label>
          <input
            id={`sms-phone-${band}`}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="Mobile number"
            value={smsPhone}
            onChange={(e) => setSmsPhone(e.target.value)}
            className="mt-1 w-full rounded-md border px-3 py-2 bg-background font-body text-sm"
            style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}
          />
          <label className="mt-2 flex items-start gap-2 font-body text-sm text-muted-foreground">
            <input type="checkbox" checked={smsConsent} onChange={(e) => setSmsConsent(e.target.checked)} className="mt-1" />
            <span>
              Text me order updates from The Eden Institute at this number: an order confirmation, when it ships and when it is delivered (up to 3 messages per order). Message and data rates may apply. Reply STOP to opt out, HELP for help. See our{" "}
              <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
            </span>
          </label>

          <button
            type="button"
            data-cta={cta}
            onClick={startCheckout}
            disabled={loading}
            className={`mt-5 inline-flex w-full items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-8 py-4 rounded-md transition-opacity ${
              loading ? "opacity-60 cursor-wait" : "hover:opacity-90"
            }`}
            style={{ backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" }}
          >
            {loading ? "Opening checkout..." : isBoth ? `Order both sets, ${money(product.retail_price_cents)}` : `Order the set, ${money(product.retail_price_cents)}`}
          </button>

          {error && (
            <p className="font-body text-sm mt-3" style={{ color: "hsl(var(--destructive))" }} role="alert">{error}</p>
          )}

          <ul className="font-body text-xs mt-4 space-y-1 text-muted-foreground">
            <li>Secure checkout by Stripe. Card, Apple Pay, or pay over time.</li>
            <li>Printed to order for you and shipped tracked within the United States, usually at your door in about two to three weeks.</li>
            <li>Change your mind or fix your address within 48 hours for a full refund, before printing begins.</li>
          </ul>
          <p className="font-body text-xs mt-3 text-muted-foreground">
            <a href="/returns" className="underline" style={{ color: "hsl(var(--eden-forest))" }}>Read the full policy</a>{" "}
            before you buy.
          </p>
        </>
      )}
    </div>
  );
}
