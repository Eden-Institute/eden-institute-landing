// web/components/islands/EsaCart.tsx
//
// The scholarship-program cart page (West Virginia Hope, Camila 2026-12-14): Add to cart, View cart,
// and a checkout that takes the family's email and the program's. Rules and prices: web/lib/esaCart.ts.
// Both addresses go to create-checkout, which refuses a missing or repeated one, and the program is then
// copied on every order email (supabase/functions/_shared/order-copy.ts). The Online Year sign-in code
// goes to the family only, and the page says so.
//
// Closed until ESA_CART_OPEN: the cart works, but the pay buttons say the page is not open. A browser
// holding the E2E test token can still pay with a test card (create-checkout-e2e), except the Starter,
// which the test twin does not sell.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { friendlyEfError } from "@/components/apothecary/friendlyEfError";
import { getFbAttribution } from "@/lib/fbAttribution";
import { getCheckoutAttribution } from "@/lib/attribution";
import { trackCta } from "@/lib/trackCta";
import { onlineYearTestHeaders } from "../../lib/onlineYearTesting";
import { OY_APPROVED, OY_APPROVED_ORDER_PAGE } from "../../lib/onlineYearCopy";
import { cleanContactEmail } from "./CheckoutContact";
import {
  ESA_CART_OPEN,
  ESA_CART_STORAGE,
  afterPaid,
  canAdd,
  cartCount,
  checkoutBody,
  offeredProducts,
  planPayments,
  readCart,
  setQty,
  type EsaCartState,
  type EsaPayment,
} from "../../lib/esaCart";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const border = { borderColor: "hsl(var(--eden-gold) / 0.45)" };
const bark = { color: "hsl(var(--eden-bark))" };
const forest = { color: "hsl(var(--eden-forest))" };
const primary = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-parchment))" };
const field = "mt-1 w-full rounded-md border px-3 py-2.5 bg-white font-body text-base sm:text-sm";

const load = (): EsaCartState => {
  try { return readCart(window.localStorage.getItem(ESA_CART_STORAGE)); } catch { return {}; }
};
const save = (c: EsaCartState) => {
  try { window.localStorage.setItem(ESA_CART_STORAGE, JSON.stringify(c)); } catch { /* private window: the cart lasts this visit */ }
};

export default function EsaCart({ open = ESA_CART_OPEN }: { open?: boolean }) {
  const [cart, setCart] = useState<EsaCartState>(load);
  const [view, setView] = useState<"shop" | "cart">("shop");
  const [notice, setNotice] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [familyEmail, setFamilyEmail] = useState("");
  const [programEmail, setProgramEmail] = useState("");
  const [childNames, setChildNames] = useState<Record<string, string[]>>({});
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [test] = useState(() => onlineYearTestHeaders());

  const change = (next: EsaCartState) => { setCart(next); save(next); };

  // Back from Stripe: ?paid=<payment> takes that payment's lines out and shows what is left.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paid = params.get("paid");
    const cancelled = params.get("cancelled");
    if (!paid && cancelled === null) return;
    setView("cart");
    if (paid) {
      const left = afterPaid(load(), paid);
      change(left);
      setNotice(cartCount(left) > 0
        ? "Thank you! That order went through, and the confirmation is on its way to both email addresses."
        : "Thank you! Your order went through, and the confirmation is on its way to both email addresses.");
    } else {
      setNotice("No payment was taken. Your cart is still here.");
    }
    // A refresh or a shared link must not repeat this.
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const payments = useMemo(() => planPayments(cart), [cart]);
  const count = cartCount(cart);
  const products = offeredProducts();

  const names = (p: EsaPayment): string[] => {
    const have = childNames[p.key] ?? [];
    return Array.from({ length: p.lines[0].qty }, (_, i) => have[i] ?? "");
  };

  async function pay(p: EsaPayment) {
    if (busy) return;
    setError("");
    const family = cleanContactEmail(familyEmail);
    const program = cleanContactEmail(programEmail);
    if (familyName.trim().length < 2) return setError("Please add the parent's first and last name.");
    if (!family) return setError("Please add the family's email address.");
    if (!program) return setError("Please add the scholarship program's email address.");
    if (family.toLowerCase() === program.toLowerCase()) return setError("The two email addresses are the same. Please enter the family's address and the program's address.");
    if (p.kind === "online_year") {
      if (names(p).some((n) => !n.trim())) return setError("Please add each child's first name or nickname for the Online Year.");
      if (!agree) return setError("Please tick the Online Year agreement box.");
    }
    trackCta("checkout-start", { lookupKey: p.lines[0].id });
    setBusy(p.key);
    try {
      const { data, error: fnError } = await supabase.functions.invoke(test.e2e ? "create-checkout-e2e" : "create-checkout", {
        ...(Object.keys(test.headers).length ? { headers: test.headers } : {}),
        body: {
          ...getFbAttribution(), attribution: getCheckoutAttribution(),
          ...checkoutBody(p, { familyName, familyEmail: family, programEmail: program, childNames: { [p.key]: names(p) }, agree }),
        },
      });
      if (fnError) throw new Error((await friendlyEfError(fnError, "")) || "");
      if (!data?.url) throw new Error("");
      window.location.href = data.url as string;
    } catch (err) {
      setError((err instanceof Error && err.message) || "We could not open checkout. Please try again, or email hello@edeninstitute.health.");
      setBusy(null);
    }
  }

  const canPay = open || test.e2e;

  return (
    <section className="max-w-3xl mx-auto px-5 py-10" data-esa-cart="WV">
      {test.e2e && (
        <p className="font-body text-sm font-bold rounded-md px-3 py-2 mb-4" style={{ backgroundColor: "#FFF3B0", color: "#5A4600" }} role="status">
          E2E TEST MODE: Stripe test checkout, fake cards only.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="font-serif text-3xl font-bold" style={forest}>{view === "shop" ? "Eden's Table for West Virginia families" : "Your cart"}</h1>
        <button type="button" onClick={() => { setView(view === "shop" ? "cart" : "shop"); setError(""); }} className="rounded-md px-5 py-3 font-body font-semibold" style={primary}>
          {view === "shop" ? `View cart (${count})` : "Keep shopping"}
        </button>
      </div>

      {notice && <p className="font-body text-sm mb-5 rounded-md px-4 py-3" style={{ backgroundColor: "hsl(var(--eden-cream))", ...bark }} role="status">{notice}</p>}

      {view === "shop" && (
        <>
          <p className="font-body mb-6" style={bark}>
            A Bible-based science curriculum in plant science (botany). Sprouts is for grades K-2 and Seedlings is for grades 3-5. Add what each student needs, then open the cart.
          </p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {products.map((p) => (
              <li key={p.id} className="rounded-lg border bg-white p-5 flex flex-col" style={border}>
                <p className="font-serif text-lg font-bold" style={forest}>{p.name}</p>
                <p className="font-body text-sm text-muted-foreground mt-1 flex-1">{p.note}</p>
                <p className="font-serif text-2xl font-bold mt-3" style={bark}>{money(p.cents)}</p>
                <button
                  type="button"
                  aria-label={`Add to cart: ${p.name}`}
                  disabled={(cart[p.id] ?? 0) >= p.maxQty}
                  onClick={() => {
                    if (!canAdd(cart, p.id)) {
                      setNotice(`${p.name} needs its own order. Please check out what is in your cart first, then add it.`);
                      return;
                    }
                    change(setQty(cart, p.id, (cart[p.id] ?? 0) + 1));
                    setNotice(`Added: ${p.name}`);
                  }}
                  className="mt-3 rounded-md px-5 py-3 font-body font-semibold disabled:opacity-50"
                  style={primary}
                >
                  {(cart[p.id] ?? 0) > 0 ? `Add to cart (${cart[p.id]} in cart)` : "Add to cart"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {view === "cart" && count === 0 && <p className="font-body" style={bark}>Your cart is empty.</p>}

      {view === "cart" && count > 0 && (
        <>
          <ul className="space-y-3">
            {products.filter((p) => cart[p.id]).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4" style={border}>
                {/* Plain text on purpose: Hope's browser extension reads the name, amount and price off this page. */}
                <span className="font-body" style={bark}>
                  <span className="block font-semibold">{p.name}</span>
                  <span className="block text-sm">{p.kind === "online_year" ? "Children" : "Quantity"}: {cart[p.id]}</span>
                  <span className="block text-sm">Price: {money(payments.flatMap((x) => x.lines).find((l) => l.id === p.id)?.cents ?? p.cents * cart[p.id])}</span>
                </span>
                <span className="flex items-center gap-3">
                  <label className="font-body text-sm flex items-center gap-2">
                    Change
                    <select aria-label={`Amount: ${p.name}`} value={cart[p.id]} onChange={(e) => change(setQty(cart, p.id, Number(e.target.value)))} className="rounded-md border px-2 py-1 bg-white text-base" style={border}>
                      {Array.from({ length: p.maxQty }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <button type="button" aria-label={`Remove: ${p.name}`} onClick={() => change(setQty(cart, p.id, 0))} className="font-body text-sm underline text-muted-foreground">Remove</button>
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-8">
            <label htmlFor="esa-family-name" className="block font-body text-sm font-semibold" style={bark}>Parent's first and last name</label>
            <input id="esa-family-name" type="text" autoComplete="name" maxLength={120} value={familyName} onChange={(e) => setFamilyName(e.target.value)} className={field} style={border} />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="esa-family-email" className="block font-body text-sm font-semibold" style={bark}>Family's email</label>
              <input id="esa-family-email" type="email" autoComplete="email" value={familyEmail} onChange={(e) => setFamilyEmail(e.target.value)} className={field} style={border} />
            </div>
            <div>
              <label htmlFor="esa-program-email" className="block font-body text-sm font-semibold" style={bark}>Scholarship program's email</label>
              <input id="esa-program-email" type="email" autoComplete="off" value={programEmail} onChange={(e) => setProgramEmail(e.target.value)} className={field} style={border} />
            </div>
          </div>
          <p className="font-body text-sm text-muted-foreground mt-2">
            Both addresses get every email about this order, including the itemized receipt{payments.some((p) => p.kind === "print") ? " and shipping updates" : ""}.
            {payments.some((p) => p.kind === "online_year") && " Online Year sign-in codes go to the family's email only, because a code opens the family's account."}
          </p>

          <div className="mt-4 space-y-4">
            {payments.map((p) => (
              <div key={p.key} className="rounded-lg border bg-white p-5" style={border} data-esa-payment={p.key}>
                <p className="font-serif text-lg font-bold" style={forest}>{p.title}</p>
                <ul className="font-body text-sm mt-2 space-y-1">
                  {p.lines.map((l) => (
                    <li key={l.id} className="flex justify-between gap-4"><span>{l.qty} x {l.name}</span><span>{money(l.cents)}</span></li>
                  ))}
                  {p.kind === "print" && !p.problem && <li className="flex justify-between gap-4"><span>Shipping</span><span>{money(p.shippingCents)}</span></li>}
                  {!p.problem && <li className="flex justify-between gap-4 font-bold border-t pt-1" style={border}><span>Total before tax</span><span>{money(p.totalCents)}</span></li>}
                </ul>

                {p.kind === "online_year" && (
                  <div className="mt-3 space-y-2">
                    {/* The one case where checkout charges less than this page shows (create-checkout planOnlineYearCart). */}
                    <p className="font-body text-sm text-muted-foreground">{OY_APPROVED_ORDER_PAGE.siblingNote}</p>
                    {names(p).map((n, i) => (
                      <div key={i}>
                        <label htmlFor={`${p.key}-child-${i}`} className="block font-body text-sm">{OY_APPROVED.childLabel}{names(p).length > 1 ? ` (${i + 1})` : ""}</label>
                        <input id={`${p.key}-child-${i}`} type="text" autoComplete="off" maxLength={40} value={n} className={field} style={border}
                          onChange={(e) => setChildNames((prev) => ({ ...prev, [p.key]: names(p).map((x, j) => (j === i ? e.target.value : x)) }))} />
                      </div>
                    ))}
                    <label className="flex items-start gap-2 font-body text-sm">
                      <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                      <span>{OY_APPROVED.agreement}</span>
                    </label>
                  </div>
                )}

                {p.problem ? (
                  <p className="font-body text-sm mt-3" style={{ color: "hsl(var(--destructive))" }}>{p.problem}</p>
                ) : (
                  <button type="button" disabled={!canPay || busy !== null} onClick={() => pay(p)} className="mt-4 w-full rounded-md px-5 py-3 font-body font-semibold disabled:opacity-50" style={primary}>
                    {!canPay ? "Not open for orders yet" : busy === p.key ? "Opening checkout..." : `Check out: ${money(p.totalCents)}`}
                  </button>
                )}
              </div>
            ))}
          </div>

          {error && <p className="font-body text-sm mt-4" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>}
        </>
      )}
    </section>
  );
}
