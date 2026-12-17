// The one-reminder box starts TICKED for a visitor in the US (founder tap 2026-12-16,
// "Yes, pre-tick for US (Recommended)"). (Its 12/16 reason, "7 of 8 left checkouts got no
// reminder only because the box was unticked", was corrected 12/17: all 8 were no-email
// Deep-Dive sessions, none after a site visit.)
//
// Pins (each fails on the code before this change, where every box started unticked):
//   - a server-reported country of exactly "US" ticks the box, and the yes reaches create-checkout
//   - any other country, and an unknown one, leaves it unticked and sends a no
//   - a shopper's untick is kept, and a lookup that answers after she touched the box changes nothing
//   - the lookup fails closed: error, non-200, junk, a lowercase code or no answer in time -> null
//   - api/visitor-country answers from Vercel's x-vercel-ip-country header, never cached for others
//   - every box on the site (the store boxes, Back to Eden's step, ReminderOnlyBox, Online Year,
//     Wired) gets its state from the shared hooks

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vercelJsonRaw from "../../vercel.json?raw";
import { route, type VercelConfig } from "./vercelRouting";

// The country the page's lookup answers with, per test.
let answer: () => Promise<string | null> = () => Promise.resolve(null);
vi.mock("../../web/lib/visitorCountry", async (orig) => ({
  ...(await orig<typeof import("../../web/lib/visitorCountry")>()),
  getVisitorCountry: () => answer(),
  knownVisitorCountry: () => undefined,
}));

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
vi.mock("@/lib/trackCta", () => ({ trackCta: () => {} }));
vi.mock("../../web/components/islands/PayOverTime", () => ({ default: () => null }));

import StarterBuyBox from "../../web/components/islands/StarterBuyBox";
import PrintBuyBox from "../../web/components/islands/PrintBuyBox";
import BookCheckoutController from "../../web/components/islands/BookCheckoutController";
import OnlineYearCheckout from "../../web/components/islands/OnlineYearCheckout";
import {
  CONTACT_EMAIL_LABEL,
  REMINDER_BOX_LINE,
  reminderStartsTicked,
  useCheckoutContact,
  useReminderBox,
} from "../../web/components/islands/CheckoutContact";
import { lookupVisitorCountry, VISITOR_COUNTRY_TIMEOUT_MS, VISITOR_COUNTRY_URL } from "../../web/lib/visitorCountry";
import handler, { COUNTRY_HEADER, RESPONSE_HEADERS, countryFromHeader } from "../../api/visitor-country";
import { OY_APPROVED } from "../../web/lib/onlineYearCopy";
import { likelyNeedsGround } from "../../supabase/functions/_shared/print-pricing";

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-20T12:00:00Z"));
  invoke.mockReset();
  invoke.mockResolvedValue({ data: {}, error: null });
  answer = () => Promise.resolve(null);
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
const box = () => screen.getByLabelText(REMINDER_BOX_LINE) as HTMLInputElement;
const sentBody = () => (invoke.mock.calls[0][1] as { body: Record<string, unknown> }).body;

/** A lookup the test answers by hand, to act before it lands. */
function deferred() {
  let settle: (c: string | null) => void = () => {};
  const p = new Promise<string | null>((r) => (settle = r));
  return { p, settle };
}

describe("reminderStartsTicked", () => {
  it("is true only for exactly US", () => {
    expect(reminderStartsTicked("US")).toBe(true);
    for (const c of ["CA", "GB", "MX", "us", "", null, undefined]) expect(reminderStartsTicked(c)).toBe(false);
  });
});

describe("lookupVisitorCountry fails closed", () => {
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("asks our own endpoint and returns the server's two-letter code", async () => {
    const f = reply(200, { country: "US" });
    expect(await lookupVisitorCountry(f, 1500)).toBe("US");
    expect(f).toHaveBeenCalledWith(VISITOR_COUNTRY_URL, expect.anything());
    // Bot Protection (Challenge) recognises a passed browser by its cookie: the lookup must send it (L2 review 12/16).
    expect(f).toHaveBeenCalledWith(VISITOR_COUNTRY_URL, expect.objectContaining({ credentials: "same-origin" }));
    expect(await lookupVisitorCountry(reply(200, { country: "CA" }), 1500)).toBe("CA");
  });

  it("unknown, error, non-200, junk or a network failure -> null", async () => {
    expect(await lookupVisitorCountry(reply(200, { country: null }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(reply(200, {}), 1500)).toBeNull();
    expect(await lookupVisitorCountry(reply(200, { country: "us" }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(reply(200, { country: "USA" }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(reply(500, { country: "US" }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(reply(429, { country: "US" }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(vi.fn(async () => new Response("<html>challenge</html>", { status: 200 })), 1500)).toBeNull();
    expect(await lookupVisitorCountry(vi.fn(async () => { throw new TypeError("offline"); }), 1500)).toBeNull();
    expect(await lookupVisitorCountry(undefined, 1500)).toBeNull();
  });

  it("no answer in time -> null, and the request is aborted", async () => {
    let signal: AbortSignal | undefined;
    const slow = vi.fn((_u: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    expect(await lookupVisitorCountry(slow, 20)).toBeNull();
    expect(signal?.aborted).toBe(true);
  });

  // Regression 2026-12-17: live, the first lookup of a visit took 1,513 ms (a cold start) and
  // the old 1,500 ms limit left a US visitor's box unticked. The default wait must cover that.
  it("a cold-start answer after 1.5 s still counts with the default wait", async () => {
    vi.useFakeTimers();
    try {
      const coldStart = vi.fn(
        () => new Promise<Response>((r) => setTimeout(() => r(new Response(JSON.stringify({ country: "US" }), { status: 200 })), 1600)),
      );
      const answer = lookupVisitorCountry(coldStart);
      await vi.advanceTimersByTimeAsync(1600);
      expect(await answer).toBe("US");
      expect(VISITOR_COUNTRY_TIMEOUT_MS).toBeGreaterThanOrEqual(4000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("api/visitor-country", () => {
  const get = (country?: string) =>
    handler(new Request("https://edeninstitute.health/api/visitor-country", { headers: country === undefined ? {} : { [COUNTRY_HEADER]: country } }));

  it("answers Vercel's x-vercel-ip-country header", async () => {
    expect(COUNTRY_HEADER).toBe("x-vercel-ip-country");
    expect(await (await get("US")).json()).toEqual({ country: "US" });
    expect(await (await get("GB")).json()).toEqual({ country: "GB" });
  });

  it("missing or junk header -> null", async () => {
    expect(await (await get()).json()).toEqual({ country: null });
    expect(await (await get("XX1")).json()).toEqual({ country: null });
    expect(countryFromHeader("")).toBeNull();
  });

  it("is never cached for another visitor, and refuses writes", async () => {
    expect(RESPONSE_HEADERS["Cache-Control"]).toMatch(/^private/);
    expect((await get("US")).headers.get("Cache-Control")).toMatch(/^private/);
    const post = await handler(new Request("https://edeninstitute.health/api/visitor-country", { method: "POST" }));
    expect(post.status).toBe(405);
  });

  it("no redirect or rewrite in vercel.json claims the path", () => {
    const config = JSON.parse(vercelJsonRaw) as VercelConfig;
    const fileFor = (p: string) => (p === VISITOR_COUNTRY_URL ? "api/visitor-country.ts" : null);
    expect(route(config, VISITOR_COUNTRY_URL, fileFor)).toEqual({ kind: "file", file: "api/visitor-country.ts" });
  });
});

describe("the shared hooks", () => {
  it.each([["US", true], ["CA", false], [null, false]] as const)("useCheckoutContact: country %s -> ticked %s", async (country, ticked) => {
    answer = () => Promise.resolve(country);
    const { result } = renderHook(() => useCheckoutContact());
    expect(result.current[0]).toEqual({ email: "", remind: false });
    await flush();
    expect(result.current[0].remind).toBe(ticked);
  });

  it.each([["US", true], ["DE", false], [null, false]] as const)("useReminderBox: country %s -> ticked %s", async (country, ticked) => {
    answer = () => Promise.resolve(country);
    const { result } = renderHook(() => useReminderBox());
    await flush();
    expect(result.current[0]).toBe(ticked);
  });

  it("a box the shopper touched before the lookup answered is never re-ticked", async () => {
    const d = deferred();
    answer = () => d.p;
    const a = renderHook(() => useCheckoutContact());
    act(() => a.result.current[1]((v) => ({ ...v, remind: true })));
    act(() => a.result.current[1]((v) => ({ ...v, remind: false })));
    const b = renderHook(() => useReminderBox());
    act(() => b.result.current[1](false));
    await act(async () => d.settle("US"));
    await flush();
    expect(a.result.current[0].remind).toBe(false);
    expect(b.result.current[0]).toBe(false);
  });

  it("typing the email is not touching the box: the US tick still lands", async () => {
    const d = deferred();
    answer = () => d.p;
    const { result } = renderHook(() => useCheckoutContact());
    act(() => result.current[1]((v) => ({ ...v, email: "mom@example.com" })));
    await act(async () => d.settle("US"));
    await flush();
    expect(result.current[0]).toEqual({ email: "mom@example.com", remind: true });
  });
});

describe.each([
  ["StarterBuyBox", () => render(<StarterBuyBox cta="t" />), /Get the Starter Unit, \$39$/],
  ["PrintBuyBox", () => render(<PrintBuyBox cta="t" />), /Order the set, \$249\.00/],
])("%s", (_name, mount, buttonName) => {
  async function buy() {
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: buttonName }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody().email).toBe("mom@example.com");
  }

  it("US: the box is ticked and the yes rides with the email", async () => {
    answer = () => Promise.resolve("US");
    mount();
    await screen.findByLabelText(REMINDER_BOX_LINE);
    await waitFor(() => expect(box().checked).toBe(true));
    await buy();
    expect(sentBody().reminder_consent).toBe(true);
  });

  it.each([["CA"], ["GB"], [null]])("country %s: the box stays unticked and sends a no", async (country) => {
    answer = () => Promise.resolve(country);
    mount();
    await screen.findByLabelText(REMINDER_BOX_LINE);
    await flush();
    expect(box().checked).toBe(false);
    await buy();
    expect(sentBody().reminder_consent).toBe(false);
  });

  it("US, and the shopper unticks it: her no is what is sent", async () => {
    answer = () => Promise.resolve("US");
    mount();
    await screen.findByLabelText(REMINDER_BOX_LINE);
    await waitFor(() => expect(box().checked).toBe(true));
    fireEvent.click(box());
    expect(box().checked).toBe(false);
    await flush();
    expect(box().checked).toBe(false);
    await buy();
    expect(sentBody().reminder_consent).toBe(false);
  });
});

describe("BookCheckoutController (Back to Eden step and ReminderOnlyBox)", () => {
  function mountPage(buy: string, qtyOptions?: number) {
    document.body.innerHTML = `
      <div data-book-buy-row>
        ${qtyOptions ? `<select data-book-qty="${buy}"><option value="${qtyOptions}" selected>${qtyOptions}</option></select>` : ""}
        <button data-book-buy="${buy}">Buy</button>
      </div>`;
    const host = document.createElement("div");
    document.body.appendChild(host);
    render(<BookCheckoutController live />, { container: host });
  }

  it.each([["US", true], ["CA", false], [null, false]] as const)("the email step, country %s: box ticked %s and the same value is sent", async (country, ticked) => {
    answer = () => Promise.resolve(country);
    mountPage("paperback-digital");
    await flush();
    fireEvent.click(document.querySelector(`[data-book-buy="paperback-digital"]`)!);
    await screen.findByRole("dialog", { name: "Your email" });
    expect(box().checked).toBe(ticked);
    fireEvent.change(screen.getByLabelText(CONTACT_EMAIL_LABEL), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody()).toMatchObject({ email: "mom@example.com", reminder_consent: ticked });
  });

  it("a heavy print order's ReminderOnlyBox: ticked for the US, and an untick is sent as a no", async () => {
    answer = () => Promise.resolve("US");
    let copies = 1;
    while (copies <= 10 && !likelyNeedsGround([{ sku: "bte_study_journal_print", qty: copies }])) copies++;
    mountPage("study-journal-print", copies);
    await flush();
    fireEvent.click(document.querySelector(`[data-book-buy="study-journal-print"]`)!);
    await screen.findByRole("dialog", { name: "Shipping address" });
    expect(box().checked).toBe(true);
    fireEvent.click(box());
    const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    set("Full name", "Test Mom");
    set("Email", "mom@example.com");
    set("Street address", "1 Main St");
    set("City", "Nashville");
    set("State", "TN");
    set("ZIP code", "37201");
    fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody()).toMatchObject({ email: "mom@example.com", reminder_consent: false });
  });
});

describe("OnlineYearCheckout", () => {
  function fillAndSubmit() {
    fireEvent.change(screen.getByLabelText("Your email"), { target: { value: "mom@example.com" } });
    fireEvent.change(screen.getByLabelText("Child's first name or nickname"), { target: { value: "Ben" } });
    fireEvent.change(screen.getByLabelText("Where do you live?"), { target: { value: "US" } });
    fireEvent.click(screen.getByLabelText(OY_APPROVED.agreement));
    fireEvent.click(screen.getByRole("button", { name: OY_APPROVED.button }));
  }
  beforeEach(() => invoke.mockResolvedValue({ data: { url: "https://checkout.stripe.com/c/x" }, error: null }));

  it("US: ticked, and reminder_consent: true is sent", async () => {
    answer = () => Promise.resolve("US");
    render(<OnlineYearCheckout />);
    await waitFor(() => expect(box().checked).toBe(true));
    fillAndSubmit();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody().reminder_consent).toBe(true);
  });

  it("unknown country: unticked even when she picks US in the form, and no consent is sent", async () => {
    answer = () => Promise.resolve(null);
    render(<OnlineYearCheckout />);
    await flush();
    expect(box().checked).toBe(false);
    fillAndSubmit();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody()).not.toHaveProperty("reminder_consent");
  });

  it("US, and she unticks it: no consent is sent", async () => {
    answer = () => Promise.resolve("US");
    render(<OnlineYearCheckout />);
    await waitFor(() => expect(box().checked).toBe(true));
    fireEvent.click(box());
    fillAndSubmit();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(sentBody()).not.toHaveProperty("reminder_consent");
  });
});

describe("every box on the site uses the shared rule", () => {
  // Wired's results page needs a live results token to render its box, so it is pinned here by
  // source: its state comes from useReminderBox (tested above) and its words from REMINDER_BOX_LINE.
  const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
  it.each([
    ["web/components/islands/WiredResults.tsx", "useReminderBox()"],
    ["web/components/islands/OnlineYearCheckout.tsx", "useReminderBox()"],
    ["web/components/islands/StarterBuyBox.tsx", "useCheckoutContact()"],
    ["web/components/islands/PrintBuyBox.tsx", "useCheckoutContact()"],
    ["web/components/islands/BookCheckoutController.tsx", "useCheckoutContact()"],
    ["src/pages/GuideLanding.tsx", "useCheckoutContact()"],
    ["src/pages/Results.tsx", "useCheckoutContact()"],
  ])("%s", (file, hook) => {
    const src = read(file);
    expect(src).toContain(hook);
    expect(src).not.toMatch(/const \[remind, setRemind\] = useState\(/);
    expect(src).not.toMatch(/useState<CheckoutContactValue>\(EMPTY_CHECKOUT_CONTACT\)/);
  });
});
