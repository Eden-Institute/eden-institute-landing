// Cart email BEFORE Stripe (lane ROI review, 2026-12-06). Real carts reached
// Stripe with no email and were left unpaid, so checkout_recoveries could never
// send the one reminder (12/3 + 12/5 Back to Eden paperback, 12/4 Seedlings set:
// reason no_email). Every cart now asks for the email on our own step first.
//
// Pins (each fails on the code before this change):
//   - Starter + printed-set boxes: pressing Buy with no email calls nothing and says why
//   - the reminder box starts unticked; ticked, its yes rides with the email
//   - Back to Eden: a buy button opens our step instead of going straight to Stripe;
//     Continue with no email calls nothing; with one, the email reaches create-checkout
//   - a heavy Back to Eden print order: the ship-to email carries the reminder yes

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const rows = [
  { sku: "sprouts_print_set", name: "Sprouts Printed Curriculum Set", retail_price_cents: 24900, shipping_tier_cents: 1200, volume_price_cents: null, volume_min_qty: null },
];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    from: () => ({
      select: () => ({
        in: (_col: string, skus: string[]) => Promise.resolve({ data: rows.filter((r) => skus.includes(r.sku)), error: null }),
      }),
    }),
  },
}));
vi.mock("@/lib/fbAttribution", () => ({ getFbAttribution: () => ({}) }));
vi.mock("@/lib/attribution", () => ({ getCheckoutAttribution: () => ({ probe: 1 }) }));
vi.mock("@/lib/pinterestTag", () => ({ pinTrack: vi.fn(), centsToValue: (c: number) => c / 100 }));
vi.mock("../../web/components/islands/PayOverTime", () => ({ default: () => null }));

import StarterBuyBox from "../../web/components/islands/StarterBuyBox";
import PrintBuyBox from "../../web/components/islands/PrintBuyBox";
import BookCheckoutController from "../../web/components/islands/BookCheckoutController";
import {
  CONTACT_EMAIL_LABEL,
  CONTACT_EMAIL_MISSING,
  REMINDER_BOX_LINE,
  contactEmailMissing,
} from "../../web/components/islands/CheckoutContact";
import { likelyNeedsGround } from "../../supabase/functions/_shared/print-pricing";
import { pinTrack } from "@/lib/pinterestTag";
import { bookOrderSummary, type BookCatalog } from "../../web/lib/bookOrderSummary";

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-20T12:00:00Z"));
  invoke.mockReset();
  vi.mocked(pinTrack).mockClear();
  invoke.mockResolvedValue({ data: {}, error: null });
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("contactEmailMissing", () => {
  it("is true for blank or unusable input and false for a real address", () => {
    expect(contactEmailMissing({ email: "", remind: false })).toBe(true);
    expect(contactEmailMissing({ email: "mom@example", remind: true })).toBe(true);
    expect(contactEmailMissing({ email: "mom@example.com.", remind: false })).toBe(true);
    expect(contactEmailMissing({ email: " mom@example.com ", remind: false })).toBe(false);
  });
});

describe.each([
  ["StarterBuyBox", () => render(<StarterBuyBox cta="t" />), /Get the Starter Unit, \$39$/],
  ["PrintBuyBox", () => render(<PrintBuyBox cta="t" />), /Order the set, \$249\.00/],
])("%s", (_name, mount, buttonName) => {
  it("Buy with no email calls nothing and asks for the email", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: buttonName }));
    expect(await screen.findByText(CONTACT_EMAIL_MISSING)).toBeInTheDocument();
    await flush();
    expect(invoke).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText(CONTACT_EMAIL_LABEL));
  });

  it("the reminder box starts unticked; ticked, its yes rides with the email", async () => {
    mount();
    const box = (await screen.findByLabelText(REMINDER_BOX_LINE)) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: buttonName }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    const [, opts] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(opts.body.email).toBe("mom@example.com");
    expect(opts.body.reminder_consent).toBe(true);
    expect(screen.queryByText(CONTACT_EMAIL_MISSING)).toBeNull();
  });
});

describe("BookCheckoutController (Back to Eden)", () => {
  function mountPage(buy: string, qtyOptions?: number, catalog?: BookCatalog) {
    document.body.innerHTML = `
      <div data-book-buy-row>
        ${qtyOptions ? `<select data-book-qty="${buy}"><option value="${qtyOptions}" selected>${qtyOptions}</option></select>` : ""}
        <button data-book-buy="${buy}">Buy</button>
      </div>`;
    const host = document.createElement("div");
    document.body.appendChild(host);
    render(<BookCheckoutController live catalog={catalog} />, { container: host });
  }

  it.each([
    ["paperback-print", { print_shop: true, items: [{ sku: "bte_paperback_print", qty: 1 }] }],
    ["paperback-digital", { book_digital: true, sku: "bte_paperback_digital" }],
    ["ubd-paperback-print", { print_shop: true, items: [{ sku: "ubd_paperback_print", qty: 1 }] }],
    ["ubd-paperback-digital", { book_digital: true, sku: "ubd_paperback_digital" }],
  ])("%s opens our email step first, and sends the email once it is given", async (buy, expected) => {
    mountPage(buy);
    fireEvent.click(document.querySelector(`[data-book-buy="${buy}"]`)!);
    const dialog = await screen.findByRole("dialog", { name: "Your email" });
    expect(dialog).toBeInTheDocument();
    await flush();
    expect(invoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    expect(await screen.findByText(CONTACT_EMAIL_MISSING)).toBeInTheDocument();
    await flush();
    expect(invoke).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    const [fn, opts] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(fn).toBe("create-checkout");
    expect(opts.body).toMatchObject({ ...expected, email: "mom@example.com", reminder_consent: false });
  });

  it("opening the step and pressing Cancel or Escape is not an add-to-cart; Continue is", async () => {
    mountPage("paperback-print");
    const buy = document.querySelector<HTMLButtonElement>(`[data-book-buy="paperback-print"]`)!;
    fireEvent.click(buy);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(buy);
    fireEvent.click(buy);
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pinTrack).not.toHaveBeenCalled();
    fireEvent.click(buy);
    fireEvent.change(await screen.findByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(pinTrack).toHaveBeenCalledTimes(1);
  });

  it.each([[true], [false]])("a heavy print order asks for the address, and its email carries the reminder box (ticked: %s)", async (tick) => {
    let copies = 1;
    while (copies <= 10 && !likelyNeedsGround([{ sku: "bte_study_journal_print", qty: copies }])) copies++;
    expect(copies).toBeLessThanOrEqual(10);
    mountPage("study-journal-print", copies);
    fireEvent.click(document.querySelector(`[data-book-buy="study-journal-print"]`)!);
    await screen.findByRole("dialog", { name: "Shipping address" });
    const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    set("Full name", "Test Mom");
    set("Email", "mom@example.com");
    set("Street address", "1 Main St");
    set("City", "Nashville");
    set("State", "TN");
    set("ZIP code", "37201");
    expect((screen.getByLabelText(REMINDER_BOX_LINE) as HTMLInputElement).checked).toBe(false);
    if (tick) fireEvent.click(screen.getByLabelText(REMINDER_BOX_LINE));
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    const [, opts] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(opts.body).toMatchObject({ print_shop: true, email: "mom@example.com", reminder_consent: tick });
    expect((opts.body.ship_to as { email?: string }).email).toBe("mom@example.com");
  });

  // Order summary (2026-12-28).
  const CATALOG: BookCatalog = {
    bte_paperback_print: { name: "Back to Eden, Paperback", cents: 2499 },
    bte_study_guide_print: { name: "Back to Eden, Study Guide", cents: 4400 },
    bte_study_journal_digital: { name: "Back to Eden, Study & Journal Edition", cents: 2900 },
  };
  const summaryText = () => document.querySelector("[data-book-summary]")?.textContent ?? null;
  const open = async (buy: string) => {
    fireEvent.click(document.querySelector(`[data-book-buy="${buy}"]`)!);
    await screen.findByRole("dialog");
  };

  it("the step names the book, the shipping and the total before tax", async () => {
    mountPage("paperback-print", undefined, CATALOG);
    await open("paperback-print");
    expect(summaryText()).toBe("Your orderBack to Eden, Paperback$24.99Shipping$8.00Total before tax$32.99");
  });

  it("counts the copies chosen, with the shipping the server charges for them", async () => {
    mountPage("paperback-print", 3, CATALOG);
    await open("paperback-print");
    expect(summaryText()).toBe("Your orderBack to Eden, Paperback x 3$74.97Shipping$10.50Total before tax$85.47");
  });

  it("a PDF says it is an instant download with no shipping", async () => {
    mountPage("study-journal-digital", undefined, CATALOG);
    await open("study-journal-digital");
    expect(summaryText()).toBe("Your orderBack to Eden, Study & Journal Edition$29.00PDF, instant downloadNo shippingTotal before tax$29.00");
  });

  it("shows no summary rather than a partial one, and checkout still works", async () => {
    mountPage("study-guide-print", undefined, { bte_paperback_print: CATALOG.bte_paperback_print });
    await open("study-guide-print");
    expect(summaryText()).toBeNull();
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(bookOrderSummary({ kind: "print", items: [{ sku: "no_rule", qty: 1 }] }, { no_rule: { name: "x", cents: 1 } })).toBeNull();
  });

  it.each([["?checkout=cancelled&promo=X", false], ["?promo=X", true]])("back from Stripe with %s: note hidden is %s, address bar cleaned", async (search, hidden) => {
    window.history.replaceState(null, "", `/back-to-eden${search}#editions`);
    const note = document.createElement("p");
    note.setAttribute("data-book-cancelled", "");
    note.className = "hidden";
    document.body.appendChild(note);
    render(<BookCheckoutController live />);
    await flush();
    expect(note.classList.contains("hidden")).toBe(hidden);
    expect(window.location.search).toBe("?promo=X");
    expect(window.location.hash).toBe("#editions");
  });

  it("a failed checkout revives its own button, not one opened after it, and a new try hides the note", async () => {
    document.body.innerHTML = `<p data-book-cancelled>note</p>
      <div data-book-buy-row><button data-book-buy="paperback-print">Buy print</button></div>
      <div data-book-buy-row><button data-book-buy="paperback-digital">Buy digital</button></div>`;
    const host = document.body.appendChild(document.createElement("div"));
    render(<BookCheckoutController live />, { container: host });
    let failFirst: (e: Error) => void = () => {};
    invoke.mockReturnValueOnce(new Promise((_, reject) => { failFirst = reject; }));
    invoke.mockReturnValue(new Promise(() => {}));
    const print = document.querySelector<HTMLButtonElement>(`[data-book-buy="paperback-print"]`)!;
    const pdf = document.querySelector<HTMLButtonElement>(`[data-book-buy="paperback-digital"]`)!;
    await open("paperback-print");
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    expect(document.querySelector("[data-book-cancelled]")!.classList.contains("hidden")).toBe(true);
    await open("paperback-digital");
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    failFirst(new Error("no"));
    await waitFor(() => expect(print.textContent).toBe("Buy print"));
    expect(print.disabled).toBe(false);
    expect(pdf.disabled).toBe(true);
    expect(pdf.textContent).toBe("Opening checkout...");
  });

  it("the phone's Back button brings the buy button back", async () => {
    // jsdom cannot navigate, so the button stays in its "Opening checkout..." state.
    invoke.mockReturnValue(new Promise(() => {}));
    mountPage("paperback-print", undefined, CATALOG);
    await open("paperback-print");
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    const buy = document.querySelector<HTMLButtonElement>(`[data-book-buy="paperback-print"]`)!;
    await waitFor(() => expect(buy.textContent).toBe("Opening checkout..."));
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(buy.disabled).toBe(false);
    expect(buy.textContent).toBe("Buy");
  });
});
