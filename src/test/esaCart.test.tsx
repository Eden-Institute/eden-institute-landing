// The scholarship-program cart (/esa/west-virginia-cart): what the cart costs and how it splits into
// payments, that the program's pinned address goes with every payment, and that it stays closed and unlisted.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/trackCta", () => ({ trackCta: () => {} }));

import EsaCart from "../../web/components/islands/EsaCart";
import { ESA_CART_OPEN, ESA_CART_PRODUCTS, ESA_CART_PROGRAM_EMAIL, ESA_CART_STORAGE, ESA_CART_KINDS, afterPaid, canAdd, checkoutBody, planPayments, readCart, setQty } from "../../web/lib/esaCart";
import { esaCopyProblems } from "../../web/lib/esaStates";
import { ONLINE_YEAR_PRICE_CENTS, onlineYearProductName } from "../../supabase/functions/_shared/online-year-checkout";

// Hope's order address (2026-12-16), typed out on purpose so a changed constant fails here.
const PROGRAM = "wvorders@studentfirsttech.com";
const FORM = { familyName: "Jane Doe", familyEmail: "mom@example.com", childNames: { online_year_sprouts: ["Ada", "Ben"] }, agree: true };
const read = (p: string) => readFileSync(p, "utf8");

describe("cart rules", () => {
  it("no item note uses sibling wording (each Online Year is for one child; MO denied that wording 12/8)", () => {
    for (const p of ESA_CART_PRODUCTS) expect(p.note, p.id).not.toMatch(/brother|sister|sibling|another child|extra child/i);
    for (const p of ESA_CART_PRODUCTS.filter((x) => x.kind === "online_year")) expect(p.note).toContain("for one child");
  });

  it("prices match the server's own constants", () => {
    const of = (id: string) => ESA_CART_PRODUCTS.find((p) => p.id === id)!.cents;
    for (const band of ["sprouts", "seedlings"] as const) {
      expect(of(`online_year_${band}`)).toBe(ONLINE_YEAR_PRICE_CENTS.first_child);
      expect(onlineYearProductName(band, "first_child")).toBeTruthy();
      expect(of(`${band}_starter_unit`)).toBe(Number(read("supabase/functions/_shared/starter-config.ts").match(/STARTER_PRICE_CENTS = (\d+)/)![1]));
    }
    expect(planPayments({ online_year_sprouts: 3 })[0].totalCents).toBe(ONLINE_YEAR_PRICE_CENTS.first_child + 2 * ONLINE_YEAR_PRICE_CENTS.sibling);
  });

  it("every printed cart it lets through is one create-checkout accepts", async () => {
    // A plain string path: lulu-config reads Deno.env, which the web type check does not know.
    const path: string = "../../supabase/functions/_shared/lulu-config";
    const { checkCartBands, luluProductBySku } = await import(/* @vite-ignore */ path);
    for (const sp of [0, 1, 2]) for (const sd of [0, 1, 2]) for (const spn of [0, 1, 5]) for (const sdn of [0, 1, 5]) {
      let cart = {};
      for (const [id, n] of [["sprouts_print_set", sp], ["seedlings_print_set", sd], ["sprouts_nb_print", spn], ["seedlings_nb_print", sdn]] as const) cart = setQty(cart, id, n);
      for (const p of planPayments(cart)) {
        if (p.problem) continue;
        expect(checkCartBands(p.items!.map((i) => i.sku), { requireSetForAddOns: true }).ok).toBe(true);
        for (const i of p.items!) expect(i.qty).toBeLessThanOrEqual(luluProductBySku(i.sku)!.maxQtyPerOrder);
      }
    }
  });

  it("one set is $261 with shipping; both sets pay the both-years price in one payment", () => {
    expect(planPayments({ sprouts_print_set: 1 })).toMatchObject([{ key: "print_sprouts", shippingCents: 1200, totalCents: 26100 }]);
    const both = planPayments({ sprouts_print_set: 1, seedlings_print_set: 1, seedlings_nb_print: 1 });
    expect(both).toHaveLength(1);
    expect(both[0]).toMatchObject({ key: "print_both", items: [{ sku: "both_bands_print_set", qty: 1 }, { sku: "seedlings_nb_print", qty: 1 }] });
    expect(both[0].lines[0].cents).toBe(42900);
    expect(afterPaid({ sprouts_print_set: 1, seedlings_print_set: 1, seedlings_nb_print: 1, online_year_sprouts: 1 }, "print_both")).toEqual({ online_year_sprouts: 1 });
  });

  it("a notebook without its set, or a parcel too heavy, says what to do instead of failing at checkout", () => {
    expect(planPayments({ sprouts_nb_print: 1 })[0].problem).toMatch(/with the printed set/);
    expect(planPayments({ seedlings_print_set: 2, seedlings_nb_print: 5 })[0].problem).toMatch(/too heavy/);
  });

  it("a saved cart is cleaned: unknown lines go, amounts are capped, a switched-off kind disappears", () => {
    expect(readCart('{"online_year_sprouts":99,"nope":1,"sprouts_starter_unit":"x"}')).toEqual({ online_year_sprouts: 10 });
    expect(readCart('{"sprouts_print_set":1,"online_year_sprouts":1}', ["starter", "online_year"])).toEqual({ online_year_sprouts: 1 });
    expect(readCart('{"sprouts_print_set":1,"online_year_sprouts":1}')).toEqual({ sprouts_print_set: 1 });
    expect(readCart("not json")).toEqual({});
  });

  it("printed books are on (Hope, in writing, 2026-12-16), and one cart is always one payment", () => {
    expect(ESA_CART_KINDS).toEqual(["print", "starter", "online_year"]);
    expect(ESA_CART_KINDS).toContain("print");
    expect(canAdd({}, "sprouts_print_set")).toBe(true);
    expect(canAdd({ sprouts_print_set: 1 }, "online_year_sprouts")).toBe(false);
    expect(canAdd({}, "online_year_sprouts")).toBe(true);
    expect(canAdd({ online_year_sprouts: 1 }, "online_year_sprouts")).toBe(true);
    expect(canAdd({ online_year_sprouts: 1 }, "online_year_seedlings")).toBe(false);
    expect(canAdd({ sprouts_starter_unit: 1 }, "online_year_sprouts")).toBe(false);
    expect(planPayments(readCart('{"sprouts_starter_unit":1,"online_year_sprouts":1}'))).toHaveLength(1);
  });

  it("the page's program address is the one the server pins", async () => {
    const path: string = "../../supabase/functions/_shared/order-copy";
    const { ESA_CART_COPY_TO } = await import(/* @vite-ignore */ path);
    expect(ESA_CART_PROGRAM_EMAIL).toBe(PROGRAM);
    expect(ESA_CART_COPY_TO.WV).toBe(ESA_CART_PROGRAM_EMAIL);
  });

  it("every payment copies the pinned address, and the server reads it back off the order", async () => {
    const path: string = "../../supabase/functions/_shared/order-copy";
    const { copyEmailFor, esaCartMetadata, esaCartReturnUrls } = await import(/* @vite-ignore */ path);
    const pays = planPayments({ sprouts_print_set: 1, seedlings_starter_unit: 1, online_year_sprouts: 2 });
    expect(pays.map((p) => p.kind)).toEqual(["print", "starter", "online_year"]);
    for (const p of pays) {
      const body = checkoutBody(p, FORM);
      const metadata = esaCartMetadata(body);
      expect(body.copy_email).toBe(PROGRAM);
      expect(copyEmailFor({ customer_email: FORM.familyEmail, raw: { metadata } })).toBe(PROGRAM);
      // A request naming some other address still copies only the pinned one.
      expect(esaCartMetadata({ ...body, copy_email: "someone@else.example" }).copy_email).toBe(PROGRAM);
      expect(esaCartReturnUrls(body)).toEqual({ success: body.success_url, cancel: body.cancel_url });
    }
    expect(checkoutBody(pays[2], FORM)).toMatchObject({ lookup_key: "online_year_cart", band: "sprouts", country: "US", child_names: ["Ada", "Ben"], agree: true });
  });
});

describe("the page", () => {
  beforeEach(() => { window.localStorage.clear(); window.history.replaceState(null, "", "/esa/west-virginia-cart"); });
  afterEach(() => { cleanup(); invoke.mockReset(); });
  const fillCart = () => {
    fireEvent.click(screen.getByRole("button", { name: "Add to cart: Sprouts (K-2) 9-Week Starter Unit" }));
    fireEvent.click(screen.getByRole("button", { name: "View cart (1)" }));
  };

  it("is open (Camila 2026-12-18), still unlisted; closed again, no order can be started", () => {
    expect(ESA_CART_OPEN).toBe(true);
    render(<EsaCart />);
    fillCart();
    expect(screen.getByRole("button", { name: /^Check out: \$/ })).toHaveProperty("disabled", false);
    expect(screen.queryByRole("button", { name: "Not open for orders yet" })).toBeNull();
    cleanup();
    render(<EsaCart open={false} />);
    fillCart();
    const b = screen.getByRole("button", { name: "Not open for orders yet" });
    expect(b).toHaveProperty("disabled", true);
    expect(read("web/pages/esa/west-virginia-cart.astro")).toContain("noindex={true}");
    for (const f of ["web/pages/sitemap.xml.ts", "web/pages/esa/index.astro", "web/lib/esaStates.ts"]) expect(read(f)).not.toContain("west-virginia-cart");
  });

  it("add, view, then check out: the family types one address, the program's is shown, not asked", async () => {
    invoke.mockResolvedValue({ data: null, error: new Error("stop here") });
    render(<EsaCart open />);
    fillCart();
    const pay = screen.getByRole("button", { name: "Check out: $39.00" });
    fireEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toMatch(/first and last name/);
    fireEvent.change(screen.getByLabelText("Parent's first and last name"), { target: { value: "Jane Doe" } });
    fireEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toMatch(/family's email/);
    fireEvent.change(screen.getByLabelText("Family's email"), { target: { value: "WVOrders@StudentFirstTech.com" } });
    fireEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toMatch(/program's order address/);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Family's email"), { target: { value: "mom@example.com" } });
    fireEvent.click(pay);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0][0]).toBe("create-checkout");
    expect(invoke.mock.calls[0][1].body).toMatchObject({ esa_cart: "WV", family_name: "Jane Doe", email: "mom@example.com", copy_email: PROGRAM, lookup_key: "sprouts_starter_unit" });
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  });

  it("has no program-email box and shows the pinned address as plain text", () => {
    const { container } = render(<EsaCart open />);
    fillCart();
    expect(screen.queryByLabelText(/program's email/i)).toBeNull();
    expect(container.querySelectorAll('input[type="email"]')).toHaveLength(1);
    expect(container.textContent).toContain(`A copy of every email about this order goes to the Hope Scholarship order team at ${PROGRAM}.`);
  });

  it("shows each item's name, amount and price as plain text, for Hope's browser extension", () => {
    window.localStorage.setItem(ESA_CART_STORAGE, '{"online_year_sprouts":2}');
    const { container } = render(<EsaCart />);
    fireEvent.click(screen.getByRole("button", { name: "View cart (2)" }));
    const text = container.querySelector("li")!.textContent!;
    expect(text).toContain("Sprouts (K-2) Online Year");
    expect(text).toContain("Children: 2");
    expect(text).toContain("Price: $178.00");
  });

  it("a second kind is not added, and the page says why", () => {
    render(<EsaCart />);
    fireEvent.click(screen.getByRole("button", { name: "Add to cart: Sprouts (K-2) 9-Week Starter Unit" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to cart: Seedlings (3-5) Online Year" }));
    expect(screen.getByRole("status").textContent).toMatch(/needs its own order/);
    expect(JSON.parse(window.localStorage.getItem(ESA_CART_STORAGE)!)).toEqual({ sprouts_starter_unit: 1 });
  });

  it("the Online Year asks for each child's name and the agreement before checkout", async () => {
    invoke.mockResolvedValue({ data: null, error: new Error("stop here") });
    window.localStorage.setItem(ESA_CART_STORAGE, '{"online_year_sprouts":1}');
    render(<EsaCart open />);
    fireEvent.click(screen.getByRole("button", { name: "View cart (1)" }));
    fireEvent.change(screen.getByLabelText("Parent's first and last name"), { target: { value: "Jane Doe" } });
    fireEvent.change(screen.getByLabelText("Family's email"), { target: { value: "mom@example.com" } });
    const pay = screen.getByRole("button", { name: "Check out: $149.00" });
    fireEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toMatch(/child's first name/);
    fireEvent.change(screen.getByLabelText("Child's first name or nickname"), { target: { value: "Ada" } });
    fireEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toMatch(/agreement/);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(pay);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0][1].body).toMatchObject({ lookup_key: "online_year_cart", child_names: ["Ada"], copy_email: PROGRAM, agree: true });
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  });

  it("back from Stripe: the paid lines leave the cart", async () => {
    window.localStorage.setItem(ESA_CART_STORAGE, '{"online_year_sprouts":1}');
    window.history.replaceState(null, "", "/esa/west-virginia-cart?paid=online_year_sprouts&session_id=cs_test_x");
    render(<EsaCart open />);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Your order went through/));
    expect(JSON.parse(window.localStorage.getItem(ESA_CART_STORAGE)!)).toEqual({});
    expect(window.location.search).toBe("");
  });

  it("words: no banned words, no dashes, and no claim of approval", () => {
    window.localStorage.setItem(ESA_CART_STORAGE, '{"online_year_sprouts":2}');
    const { container } = render(<EsaCart open />);
    const shop = container.textContent ?? "";
    fireEvent.click(screen.getByRole("button", { name: /View cart/ }));
    for (const text of [shop, container.textContent ?? ""]) {
      expect(esaCopyProblems(text)).toEqual([]);
      expect(text).not.toMatch(/approved|eligible|partner with|official/i);
    }
  });
});
