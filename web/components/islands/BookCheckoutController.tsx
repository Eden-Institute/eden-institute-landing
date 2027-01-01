/**
 * BookCheckoutController (2026-09-25; copies selector 2026-09-26). One island for every Back to Eden buy
 * button on /back-to-eden. The buttons are plain HTML in the page, marked
 * data-book-buy="<edition>-<format>" (or "both-print"); this wires their clicks to
 * create-checkout and sends the buyer to Stripe.
 *
 *   print    -> { print_shop: true, items: [...] }   Lulu print rail, band 'bte'
 *   digital  -> { book_digital: true, sku }          PDF, emailed download link
 *
 * Email step (2026-12-06, lane ROI review): every buy button now opens a small
 * step before Stripe. A light print or PDF order asks for the email (required,
 * CheckoutContact) with the one-reminder box (ticked for a US visitor since 2026-12-16); a heavy print order
 * asks for the street address (its form already requires the email) plus the same
 * box. Why: 12/3 and 12/5 Back to Eden paperback carts reached Stripe with no email
 * and were left unpaid with no way to remind them (checkout_recoveries no_email).
 *
 * Order summary (2026-12-28): the step now shows the book, the shipping and the total
 * before tax (web/lib/bookOrderSummary.ts), from the page's own `catalog`. A buyer who
 * comes back from Stripe unpaid (?checkout=cancelled) is told no payment was taken.
 *
 * Launch switch: the page renders the buttons hidden (and "Coming soon" shown)
 * until BUY_LIVE is true. With the E2E token in localStorage ('eden_e2e_token')
 * this reveals them anyway, shows a yellow banner, and routes to
 * create-checkout-e2e (Stripe test mode, fake cards, nothing printed), the same
 * switch the /books buy box uses.
 */
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getFbAttribution } from "@/lib/fbAttribution";
import { getCheckoutAttribution } from "@/lib/attribution";
import { pinTrack } from "@/lib/pinterestTag";
import { trackCta } from "@/lib/trackCta";
import { bookOrderSummary, dollars, type BookCatalog } from "../../lib/bookOrderSummary";
import { partnerPromoBody, partnerPromoCode } from "../../lib/partnerPromo";
import { likelyNeedsGround, printShippingCents } from "../../../supabase/functions/_shared/print-pricing";
import { checkShipTo, type ShipTo } from "../../../supabase/functions/_shared/ship-address";
import ShipToForm, { type ShipToDraft } from "./ShipToForm";
import CheckoutContact, {
  ReminderOnlyBox,
  checkoutContactBody,
  contactEmailMissing,
  useCheckoutContact,
} from "./CheckoutContact";

type Req =
  | { kind: "print"; items: { sku: string; qty: number }[]; value: number }
  | { kind: "digital"; sku: string; value: number };

// Dollar values are only for the ad-pixel "add to cart" event (price + one-copy
// shipping, 2026-09-26 rules); Stripe charges the real price.
const ACTIONS: Record<string, Req> = {
  "paperback-print": { kind: "print", items: [{ sku: "bte_paperback_print", qty: 1 }], value: 32.99 },
  "study-journal-print": { kind: "print", items: [{ sku: "bte_study_journal_print", qty: 1 }], value: 74 },
  "study-guide-print": { kind: "print", items: [{ sku: "bte_study_guide_print", qty: 1 }], value: 54 },
  "both-print": {
    kind: "print",
    items: [{ sku: "bte_paperback_print", qty: 1 }, { sku: "bte_study_guide_print", qty: 1 }],
    value: 79.99,
  },
  "paperback-digital": { kind: "digital", sku: "bte_paperback_digital", value: 14.99 },
  "study-journal-digital": { kind: "digital", sku: "bte_study_journal_digital", value: 29 },
  "study-guide-digital": { kind: "digital", sku: "bte_study_guide_digital", value: 19 },
  // Unschooled by Design (/unschooled-by-design, 2026-12-28).
  "ubd-paperback-print": { kind: "print", items: [{ sku: "ubd_paperback_print", qty: 1 }], value: 32.99 },
  "ubd-paperback-digital": { kind: "digital", sku: "ubd_paperback_digital", value: 14.99 },
};

const FRIENDLY: Record<string, string> = {
  BOOK_SHOP_NOT_LIVE: "Back to Eden is not quite open for orders yet. Please check back very soon.",
  UBD_SHOP_NOT_LIVE: "Unschooled by Design is not quite open for orders yet. Please check back very soon.",
  PRINT_SHOP_NOT_LIVE: "Printed orders are paused for a moment. Please email hello@edeninstitute.health and I will get your order in.",
  PRINT_SHOP_NOT_CONFIGURED: "This edition is not quite ready to order. Please check back soon, or choose another format.",
  BOOK_NOT_CONFIGURED: "This edition is not quite ready to order. Please check back soon, or choose another format.",
  RATE_LIMITED: "Too many tries in a row. Please wait a few minutes and try again.",
};

function showError(btn: HTMLElement, message: string) {
  const host = btn.closest("[data-book-buy-row]") ?? btn.parentElement;
  if (!host) return;
  let p = host.parentElement?.querySelector<HTMLElement>("[data-book-error]") ?? null;
  if (!p) {
    p = document.createElement("p");
    p.setAttribute("data-book-error", "");
    p.setAttribute("role", "alert");
    p.className = "mt-2 font-body text-sm";
    p.style.color = "#9b2c2c";
    host.insertAdjacentElement("afterend", p);
  }
  p.textContent = message;
}

type Item = { sku: string; qty: number };

/** Buttons showing "Opening checkout..." with their own words, so a phone's Back button can bring them back to life. */
const opening = new Map<HTMLButtonElement, string | null>();
function resetButton(btn: HTMLButtonElement) {
  if (!opening.has(btn)) return;
  btn.disabled = false;
  btn.textContent = opening.get(btn) ?? "";
  opening.delete(btn);
}

/**
 * Open Stripe Checkout for one buy button. `shipTo` is only sent for a heavy
 * order (it ships by ground and needs a checked street address; the server
 * re-checks it and refuses a PO box or APO before any payment).
 */
async function startCheckout(
  btn: HTMLButtonElement,
  action: Req,
  items: Item[],
  token: string | null,
  contact: { email?: string; reminder_consent?: boolean },
  shipTo?: ShipTo,
) {
  // A new try: the "No payment was taken" note must not still be there if this one is paid.
  document.querySelectorAll<HTMLElement>("[data-book-cancelled]").forEach((n) => n.classList.add("hidden"));
  opening.set(btn, btn.textContent);
  btn.disabled = true;
  btn.textContent = "Opening checkout...";
  // Funnel moment: one checkout-start per create-checkout invoke (the founder
  // dashboard's "Checkout starts" counts only this event).
  trackCta("checkout-start", { lookupKey: action.kind === "print" ? items[0]?.sku ?? null : action.sku });
  try {
    // A partner's ?promo= code for this visit (web/lib/partnerPromo.ts, 2026-11-17).
    const promo = partnerPromoBody(partnerPromoCode());
    const body =
      action.kind === "print"
        ? { ...getFbAttribution(), attribution: getCheckoutAttribution(), ...contact, print_shop: true, items, sms_consent: false, ...(shipTo ? { ship_to: shipTo } : {}), ...promo }
        : { ...getFbAttribution(), attribution: getCheckoutAttribution(), ...contact, book_digital: true, sku: action.sku, ...promo };
    const { data, error } = await supabase.functions.invoke(token ? "create-checkout-e2e" : "create-checkout", {
      ...(token ? { headers: { "x-eden-e2e": token } } : {}),
      body,
    });
    if (error) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = (error as any)?.context;
      let detail: { error?: string; code?: string } | null = null;
      try {
        detail = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
      } catch {
        detail = null;
      }
      throw new Error((detail?.code && FRIENDLY[detail.code]) || detail?.error || error.message);
    }
    if (!data?.url) throw new Error("Checkout did not return a link.");
    window.location.href = data.url as string;
  } catch (err) {
    showError(
      btn,
      err instanceof Error && err.message
        ? err.message
        : "We could not open checkout. Please try again, or email hello@edeninstitute.health.",
    );
    resetButton(btn);
  }
}

export default function BookCheckoutController({ live, catalog }: { live: boolean; catalog?: BookCatalog }) {
  const [e2eToken, setE2eToken] = useState<string | null>(null);
  /** An order waiting at the email step (or, heavy, the street address step). */
  const [pending, setPending] = useState<{
    btn: HTMLButtonElement;
    action: Req;
    items: Item[];
    token: string | null;
    pin: { value: number; currency: string; order_quantity: number };
    heavy: boolean;
  } | null>(null);
  const [shipTo, setShipTo] = useState<ShipToDraft>({});
  const [shipError, setShipError] = useState<string | null>(null);
  // Reminder box ticked for a US visitor, unticked otherwise (2026-12-16). Mounted with the page,
  // so the lookup has usually answered before the step opens: no visible flip.
  const [contact, setContact] = useCheckoutContact();
  const [emailMissing, setEmailMissing] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let token: string | null = null;
    try {
      token = localStorage.getItem("eden_e2e_token");
    } catch {
      token = null;
    }
    setE2eToken(token);
    if (token && !live) {
      document.querySelectorAll<HTMLElement>("[data-book-buy]").forEach((b) => b.classList.remove("hidden"));
      document.querySelectorAll<HTMLElement>("[data-book-buy-qty-label]").forEach((b) => b.classList.remove("hidden"));
      document.querySelectorAll<HTMLElement>("[data-book-soon]").forEach((s) => s.classList.add("hidden"));
    }

    // Copies change the shipping (founder 2026-09-26: shipping covers Lulu's cost),
    // so the amount next to each print price follows the selector, using the same
    // formula create-checkout charges.
    function onChange(ev: Event) {
      const sel = (ev.target as HTMLElement | null)?.closest<HTMLSelectElement>("[data-book-qty]");
      if (!sel) return;
      const action = ACTIONS[sel.dataset.bookQty ?? ""];
      const out = document.querySelector<HTMLElement>(`[data-book-ship="${sel.dataset.bookQty ?? ""}"]`);
      if (!action || action.kind !== "print" || action.items.length !== 1 || !out) return;
      const copies = Math.min(10, Math.max(1, Math.floor(Number(sel.value)) || 1));
      const cents = printShippingCents([{ sku: action.items[0].sku, qty: copies }]);
      if (cents == null) return;
      out.textContent = `+ ${(cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} shipping${copies > 1 ? ` for ${copies}` : ""}`;
    }

    function onClick(ev: Event) {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-book-buy]");
      if (!btn) return;
      const action = ACTIONS[btn.dataset.bookBuy ?? ""];
      if (!action) return;
      ev.preventDefault();
      if (btn.disabled) return;

      // Copies (2026-09-26, groups ordering together): a single-title print
      // button may have a 1-10 selector next to it (data-book-qty). The server
      // re-checks the cap (10, lulu-config.ts); anything unreadable is 1.
      const qtyEl = document.querySelector<HTMLSelectElement>(`[data-book-qty="${btn.dataset.bookBuy ?? ""}"]`);
      const copies = qtyEl ? Math.min(10, Math.max(1, Math.floor(Number(qtyEl.value)) || 1)) : 1;
      const items = action.kind === "print"
        ? action.items.length === 1 ? [{ ...action.items[0], qty: copies }] : action.items
        : [];

      // Pinterest addtocart fires on "Continue to checkout", not here: opening the
      // step and pressing Cancel is not an add to cart.
      const pin = {
        value: action.kind === "print" && action.items.length === 1 ? Math.round(action.value * copies * 100) / 100 : action.value,
        currency: "USD",
        order_quantity: action.kind === "print" ? items.reduce((n, i) => n + i.qty, 0) : 1,
      };

      // Every order stops at our own step first: the email (light print and PDF)
      // or the street address (heavy print ships by ground), never straight to Stripe.
      setShipError(null);
      setEmailMissing(false);
      setPending({ btn, action, items, token, pin, heavy: action.kind === "print" && likelyNeedsGround(items) });
    }

    document.addEventListener("click", onClick);
    document.addEventListener("change", onChange);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("change", onChange);
    };
  }, [live]);

  // Back from Stripe without paying. The cancel link (?checkout=cancelled) unhides the page's
  // own note, then leaves the address bar so a reload or a later visit does not repeat it.
  // The phone's Back button instead restores the page as it was, with the buy button still
  // off and reading "Opening checkout...": switch it back on.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") === "cancelled") {
      document.querySelectorAll<HTMLElement>("[data-book-cancelled]").forEach((n) => n.classList.remove("hidden"));
      url.searchParams.delete("checkout");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) [...opening.keys()].forEach(resetButton);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // Put the cursor in the first field as the step opens; Escape closes it and
  // hands focus back to the buy button.
  useEffect(() => {
    if (!pending) return;
    if (pending.heavy) document.getElementById("bte-shipto-name")?.focus();
    else emailRef.current?.focus();
    const btn = pending.btn;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setPending(null);
      btn.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pending]);

  function cancelStep() {
    const btn = pending?.btn;
    setPending(null);
    btn?.focus();
  }

  function continueToCheckout() {
    if (!pending) return;
    const p = pending;
    if (p.heavy) {
      const check = checkShipTo(shipTo);
      if (!check.ok) {
        setShipError((check as { message: string }).message);
        return;
      }
      setPending(null);
      pinTrack("addtocart", p.pin);
      void startCheckout(p.btn, p.action, p.items, p.token, checkoutContactBody({ email: check.value.email ?? "", remind: contact.remind }), check.value);
      return;
    }
    if (contactEmailMissing(contact)) {
      setEmailMissing(true);
      emailRef.current?.focus();
      return;
    }
    setPending(null);
    pinTrack("addtocart", p.pin);
    void startCheckout(p.btn, p.action, p.items, p.token, checkoutContactBody(contact));
  }

  const summary = pending
    ? bookOrderSummary(
        pending.action.kind === "print" ? { kind: "print", items: pending.items } : { kind: "digital", sku: pending.action.sku },
        catalog,
      )
    : null;
  const promoCode = pending ? partnerPromoCode() : null;

  return (
    <>
      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-4" role="dialog" aria-modal="true" aria-label={pending.heavy ? "Shipping address" : "Your email"} aria-describedby={summary ? "bte-order-summary" : undefined}>
          <div className="max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
            {summary && (
              <div className="mb-4 rounded-md border p-3 font-body text-sm" style={{ borderColor: "hsl(var(--eden-gold) / 0.5)", color: "hsl(var(--eden-bark))" }} id="bte-order-summary" data-book-summary>
                <p className="font-serif text-lg font-bold">Your order</p>
                <dl className="mt-1 space-y-1">
                  {summary.lines.map((l) => (
                    <div key={l.label} className="flex justify-between gap-4">
                      <dt>{l.label}</dt>
                      <dd>{dollars(l.cents)}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-4">
                    <dt>{summary.shippingCents == null ? "PDF, instant download" : "Shipping"}</dt>
                    <dd>{summary.shippingCents == null ? "No shipping" : dollars(summary.shippingCents)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t pt-1 font-bold" style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}>
                    <dt>Total before tax</dt>
                    <dd>{dollars(summary.totalCents)}</dd>
                  </div>
                </dl>
                {promoCode && <p className="mt-2 text-xs text-muted-foreground">Your code {promoCode} is checked on the next page.</p>}
              </div>
            )}
            {pending.heavy ? (
              <>
                <ShipToForm value={shipTo} onChange={setShipTo} idPrefix="bte-shipto" />
                {shipError && <p className="mt-2 font-body text-sm" style={{ color: "#9b2c2c" }} role="alert">{shipError}</p>}
                <ReminderOnlyBox checked={contact.remind} onChange={(remind) => setContact({ ...contact, remind })} className="mt-3" />
              </>
            ) : (
              <CheckoutContact
                value={contact}
                onChange={(v) => {
                  setContact(v);
                  if (emailMissing && !contactEmailMissing(v)) setEmailMissing(false);
                }}
                showError={emailMissing}
                emailRef={emailRef}
                idPrefix="bte-contact"
              />
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <button type="button" className="font-body text-sm underline underline-offset-4" style={{ color: "hsl(var(--eden-forest))" }} onClick={cancelStep}>
                Cancel
              </button>
              <button type="button" className="rounded-md px-5 py-2 font-body text-sm font-bold" style={{ backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" }} onClick={continueToCheckout}>
                Continue to checkout
              </button>
            </div>
          </div>
        </div>
      )}
      {e2eToken && (
        <div
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-md px-4 py-3 font-body text-sm font-bold shadow-lg md:bottom-6"
          style={{ backgroundColor: "#fde68a", color: "#78350f" }}
          role="status"
        >
          E2E TEST MODE: Stripe test checkout, fake cards only, nothing is printed.
        </div>
      )}
    </>
  );
}
