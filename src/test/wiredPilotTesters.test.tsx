// 2026-11-22 testers-only pilot (founder tap via Lane NP): what the browser sends and shows for a selected tester.
//   1. wiredApi sends x-wired-pass (her pilot pass, else the call's own link, else her saved results token), never
//      with the preview pass and never to create-checkout (its CORS does not allow it, and buying stays closed).
//   2. The results page hides every buy button and offer box when wired-results says buy_closed (removal only).
//   3. 2026-12-14 (ticket 1.4f): a tester's locked child gets the approved tester words by pilot_lock, no prices.

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredResults from "../../web/components/islands/WiredResults";
import { getBank, getResults, PILOT_KEY, PREVIEW_KEY, RESULTS_KEY, rater, startWiredCheckout } from "../../web/lib/wiredApi";

const scores = { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 };
const unlockedChild = {
  child_id: "c1", nickname: "Lily", grade: 2, unlocked: true, scores, top3: ["maker", "designer", "cultivator"], renaissance: false,
  tip_first: "low_prep", approach: { fits: [{ approach: "unit_study", room_for: ["maker", "designer"] }], already_there: false, her_approach: "charlotte_mason" },
  matches: [], coming_soon: [], offers: { blueprint: true, family_map: true },
};

function mockFetch(routes: Record<string, { status: number; body: unknown }>) {
  return vi.fn((url: string, _init?: RequestInit) => {
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    const r = hit ? hit[1] : { status: 200, body: {} };
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
  });
}
const headersOf = (f: ReturnType<typeof mockFetch>, fn: string) => {
  const call = f.mock.calls.find(([u]) => String(u).includes(fn));
  return ((call?.[1] as RequestInit | undefined)?.headers ?? {}) as Record<string, string>;
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/wired/results");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("wiredApi: the tester pass header", () => {
  it("sends her pilot pass first", async () => {
    localStorage.setItem(PILOT_KEY, "PILOTPASS");
    localStorage.setItem(RESULTS_KEY, "RESULTSTOKEN");
    const f = mockFetch({});
    vi.stubGlobal("fetch", f);
    await getBank("k2");
    expect(headersOf(f, "wired-bank")["x-wired-pass"]).toBe("PILOTPASS");
  });
  it("else the call's own link, else her saved results token", async () => {
    const f = mockFetch({});
    vi.stubGlobal("fetch", f);
    await getResults("OWNTOKEN");
    expect(headersOf(f, "wired-results")["x-wired-pass"]).toBe("OWNTOKEN");
    localStorage.setItem(RESULTS_KEY, "SAVED");
    const g = mockFetch({});
    vi.stubGlobal("fetch", g);
    await getBank("g3_5");
    expect(headersOf(g, "wired-bank")["x-wired-pass"]).toBe("SAVED");
  });
  it("a rater page sends its own link as rater:<kind>:<code>", async () => {
    const f = mockFetch({});
    vi.stubGlobal("fetch", f);
    await rater({ kind: "observer", code: "CODE123", action: "context" });
    expect(headersOf(f, "wired-rater")["x-wired-pass"]).toBe("rater:observer:CODE123");
  });
  it("nothing to send: no header", async () => {
    const f = mockFetch({});
    vi.stubGlobal("fetch", f);
    await getBank("k2");
    expect(headersOf(f, "wired-bank")["x-wired-pass"]).toBeUndefined();
  });
  it("never with the preview pass, and never to create-checkout", async () => {
    localStorage.setItem(PREVIEW_KEY, "PREVIEW");
    localStorage.setItem(PILOT_KEY, "PILOTPASS");
    const f = mockFetch({});
    vi.stubGlobal("fetch", f);
    await getBank("k2");
    expect(headersOf(f, "wired-bank")["x-wired-preview"]).toBe("PREVIEW");
    expect(headersOf(f, "wired-bank")["x-wired-pass"]).toBeUndefined();
    localStorage.removeItem(PREVIEW_KEY);
    const g = mockFetch({});
    vi.stubGlobal("fetch", g);
    await startWiredCheckout({ token: "T", product: "blueprint" });
    expect(headersOf(g, "create-checkout")["x-wired-pass"]).toBeUndefined();
  });
});

describe("wiredApi: the Wired cart carries purchase attribution (audit sec 5, fix 1)", () => {
  const bodyOf = (f: ReturnType<typeof mockFetch>, fn: string) => {
    const call = f.mock.calls.find(([u]) => String(u).includes(fn));
    return JSON.parse(String((call?.[1] as RequestInit | undefined)?.body ?? "{}")) as Record<string, unknown>;
  };
  it("sends the first touch she arrived with, next to the cart", async () => {
    window.history.replaceState(null, "", "/wired?utm_source=Facebook&utm_medium=social&utm_campaign=wired_pilot");
    const { captureFirstTouch } = await import("@/lib/attribution");
    captureFirstTouch();
    window.history.replaceState(null, "", "/wired/results");
    const f = mockFetch({ "create-checkout": { status: 200, body: { url: "https://checkout.stripe.com/x" } } });
    vi.stubGlobal("fetch", f);
    await startWiredCheckout({ token: "T", product: "blueprint" });
    const body = bodyOf(f, "create-checkout");
    expect(body.lookup_key).toBe("wired_cart");
    expect(body.product).toBe("blueprint");
    const attr = body.attribution as Record<string, unknown>;
    expect(attr.utm_source).toBe("facebook");
    expect(attr.utm_campaign).toBe("wired_pilot");
  });
  it("with nothing stored it still sends the cart (attribution is an empty object)", async () => {
    const f = mockFetch({ "create-checkout": { status: 200, body: { url: "https://checkout.stripe.com/x" } } });
    vi.stubGlobal("fetch", f);
    await startWiredCheckout({ token: "T", product: "family_map", child_ids: ["c1"] });
    const body = bodyOf(f, "create-checkout");
    expect(body.token).toBe("T");
    expect(body.child_ids).toEqual(["c1"]);
    expect(typeof body.attribution).toBe("object");
  });
});

describe("WiredResults for a tester (buy_closed)", () => {
  it("shows her results with no Blueprint or Family Map box and no buy button", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { first_name: "Sarah", children: [unlockedChild], buy_closed: true } },
      "wired-matches": { status: 200, body: { matches: [], budget_filter_offered: true } },
    }));
    const { container } = render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("How God wired Lily")).toBeTruthy());
    expect(screen.queryByText("Get Lily's Blueprint ($19)")).toBeNull();
    expect(container.querySelector('[data-offer="blueprint"]')).toBeNull();
    expect(container.querySelector('[data-offer="family_map"]')).toBeNull();
    expect(screen.queryByText(/\$47|\$28/)).toBeNull();
  });
  it("the same page for everyone else still shows the offers", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { children: [unlockedChild] } },
      "wired-matches": { status: 200, body: { matches: [], budget_filter_offered: true } },
    }));
    const { container } = render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Get Lily's Blueprint ($19)")).toBeTruthy());
    expect(container.querySelector('[data-offer="blueprint"]')).toBeTruthy();
    expect(container.querySelector('[data-offer="family_map"]')).toBeTruthy();
  });
  // Ticket 1.4f (Camila 2026-12-14, "Yes, let the free Family Map cover up to 5"): a tester's locked child gets the
  // approved tester words (Wired_Quiz_Pilot_Pieces.md section 12), never a price. Was: "keeps the approved line".
  const ana = (extra: Record<string, unknown> = {}) => ({ child_id: "c3", nickname: "Ana", grade: 7, unlocked: false, preview: { top_wiring: "seeker" }, offers: { blueprint: true, family_map: true }, ...extra });
  it("a tester's locked 3rd child before Survey 2: the surveys line and Go to my surveys, no price, no unlock buttons", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { buy_closed: true, children: [ana({ pilot_lock: "surveys" })] } },
    }));
    const { container } = render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Ana's top wiring is Seeker. Finish Surveys 1 and 2 to open Ana's full results. Your free Family Map covers up to 5 children.")).toBeTruthy());
    const link = screen.getByText("Go to my surveys") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://edeninstitute.health/wired/pilot?t=TOKEN123");
    expect(container.textContent).not.toContain("$");
    expect(screen.queryByText("Unlock with a Blueprint ($19)")).toBeNull();
    expect(screen.queryByText("Unlock with the Family Map ($47)")).toBeNull();
  });
  it("a tester's 6th child: the all-5-are-in line, no button, no price", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { buy_closed: true, children: [ana({ pilot_lock: "full" })] } },
    }));
    const { container } = render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Ana's top wiring is Seeker. Your free Family Map covers 5 children, and all 5 are in.")).toBeTruthy());
    expect(screen.queryByText("Go to my surveys")).toBeNull();
    expect(container.textContent).not.toContain("$");
  });
  it("a NON-tester's locked 3rd child still shows both prices and both buy buttons", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { children: [ana()] } },
    }));
    render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Ana's top wiring is Seeker. Your quiz includes free results for 2 children, so to see Ana's full results, unlock them with a Blueprint ($19) or the Family Map ($47).")).toBeTruthy());
    expect(screen.getByText("Unlock with a Blueprint ($19)")).toBeTruthy();
    expect(screen.getByText("Unlock with the Family Map ($47)")).toBeTruthy();
    expect(screen.queryByText("Go to my surveys")).toBeNull();
    expect(screen.queryByText(/free Family Map/)).toBeNull();
  });
  it("a non-tester's locked child ignores a stray pilot_lock: buying is open, so the price line and buttons stay", async () => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { children: [ana({ pilot_lock: "surveys" })] } },
    }));
    render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Unlock with a Blueprint ($19)")).toBeTruthy());
    expect(screen.queryByText("Go to my surveys")).toBeNull();
  });
  it.each([["null", { pilot_lock: null }], ["absent (an older wired-results)", {}]])("a tester's locked child with pilot_lock %s: only the approved Family Map line, never a price", async (_l, extra) => {
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { buy_closed: true, children: [ana(extra)] } },
    }));
    const { container } = render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Your free Family Map covers up to 5 children.")).toBeTruthy());
    expect(container.textContent).not.toContain("$");
    expect(screen.queryByText(/Your quiz includes free results/)).toBeNull();
    expect(screen.queryByText("Unlock with a Blueprint ($19)")).toBeNull();
    expect(screen.queryByText("Go to my surveys")).toBeNull();
  });
  it("under Take it for another child, once 2 are in: a tester reads the free Family Map line, everyone else the Blueprint one", async () => {
    const lily2 = { ...unlockedChild, child_id: "c2", nickname: "Ben" };
    localStorage.setItem(RESULTS_KEY, "TOKEN123");
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { buy_closed: true, children: [unlockedChild, lily2] } },
      "wired-matches": { status: 200, body: { matches: [], budget_filter_offered: true } },
    }));
    render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Your free Family Map covers up to 5 children.")).toBeTruthy());
    expect(screen.queryByText("Results for a 3rd child unlock with a Blueprint or the Family Map.")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", mockFetch({
      "wired-results": { status: 200, body: { children: [unlockedChild, lily2] } },
      "wired-matches": { status: 200, body: { matches: [], budget_filter_offered: true } },
    }));
    render(<WiredResults />);
    await waitFor(() => expect(screen.getByText("Results for a 3rd child unlock with a Blueprint or the Family Map.")).toBeTruthy());
    expect(screen.queryByText("Your free Family Map covers up to 5 children.")).toBeNull();
  });
});
