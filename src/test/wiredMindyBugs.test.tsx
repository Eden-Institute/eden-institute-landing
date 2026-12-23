// Two things tester Mindy reported on 2026-12-12:
//   1. "Answer my questions" looked stuck on question 1. It was waiting for the LEAST tap, and tapping the green answer
//      again silently un-picked it. No test had ever run the LIVE (v2, two-tap) mom's set to the end.
//   2. "Invite someone who knows Violet" opened the top of the page, where her OWN questions come first; the invite form
//      was at the very bottom.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredResults from "../../web/components/islands/WiredResults";
import { forObserver } from "../../web/components/islands/WiredRater";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { V2 } from "../../web/lib/wiredCopyV2";
import { OWN_QUESTIONS } from "../../web/lib/wiredCopy";
import { publicBank, type Bank } from "../../supabase/functions/_shared/wired-engine";

const ADULT = publicBank(JSON.parse(readFileSync("supabase/functions/_shared/wired-banks/adult-v2.json", "utf8")) as Bank);
const scores = { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 };
const kid = (id: string, nickname: string, observers_allowed = true) => ({
  child_id: id, nickname, grade: 2, unlocked: true, observers_allowed, scores, top3: ["maker", "designer", "cultivator"], renaissance: false,
  tip_first: "low_prep", matches: [], coming_soon: [], offers: { blueprint: true, family_map: true },
});
const VIOLET = "16fec4af-173d-4ddd-aadb-65d9add54a62";
const BEN = "26fec4af-173d-4ddd-aadb-65d9add54a62";

function serve(children: unknown[], own = { has_family_map: true, own_questions_answered: false }) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    void init;
    const u = String(url);
    const body = u.includes("wired-results") ? { first_name: "Mindy", children, family_map_upgrade: null, ...own }
      : u.includes("wired-bank") ? ADULT
      : u.includes("wired-observers") ? { observers: [], max: 3 }
      : u.includes("wired-submit") ? { status: "ok", token: "N" } : { matches: [], budget_filter_offered: true };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const at = (url: string) => window.history.replaceState(null, "", url);
const box = () => within(document.getElementById("own-questions")!);
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => { localStorage.clear(); localStorage.setItem(RESULTS_KEY, "TOKEN123"); at("/wired/results"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("1. Answer my questions (the live two-tap set)", () => {
  async function open() {
    const f = serve([kid(VIOLET, "Violet")]);
    render(<WiredResults />);
    fireEvent.click(await screen.findByRole("button", { name: OWN_QUESTIONS.button }));
    await waitFor(() => expect(box().getByText(ADULT.scenarios[0].prompt)).toBeTruthy());
    return f;
  }

  it("after the first tap it says in a box that a second tap is due; the same answer again never un-picks it", async () => {
    await open();
    const [a, b] = ADULT.scenarios[0].options;
    expect(box().getByText(V2.tapOne)).toBeTruthy();
    fireEvent.click(box().getByText(a.text));
    expect(box().getByText(V2.tapTwo)).toBeTruthy();
    expect(box().getByText(V2.leastHintSelf)).toBeTruthy();
    for (let n = 0; n < 3; n++) fireEvent.click(box().getByText(a.text));
    // Below the answers, so they never move under her finger.
    expect(before(box().getByText(ADULT.scenarios[0].options[2].text), box().getByText(V2.sameTap))).toBe(true);
    expect(box().getByText(V2.leastHintSelf)).toBeTruthy();
    fireEvent.click(box().getByRole("button", { name: V2.change }));
    expect(box().getByText(V2.mostHintSelf)).toBeTruthy();
    expect(box().queryByText(V2.sameTap)).toBeNull();
    fireEvent.click(box().getByText(b.text));
    fireEvent.click(box().getByText(a.text));
    expect(box().getByText(ADULT.scenarios[1].prompt)).toBeTruthy();
    expect(box().getByText(V2.tapOne)).toBeTruthy();
  });

  it("runs all 33 live questions to the end and sends most + least for each moment", async () => {
    const f = await open();
    for (const [k, s] of ADULT.scenarios.entries()) {
      expect(box().getByText(`${k + 1} of 33`)).toBeTruthy();
      fireEvent.click(box().getByText(s.options[0].text));
      fireEvent.click(box().getByText(s.options[2].text));
    }
    for (const q of ADULT.frequency) { expect(box().getByText(q.text)).toBeTruthy(); fireEvent.click(box().getByText("Often")); }
    for (const t of ADULT.teaching_style!.items) { expect(box().getByText(t.stem)).toBeTruthy(); fireEvent.click(box().getByText("Somewhere in between")); }
    await waitFor(() => expect(box().getByText(OWN_QUESTIONS.done)).toBeTruthy());
    const call = f.mock.calls.find(([u]) => String(u).includes("wired-submit"))!;
    const sent = JSON.parse(String(call[1]!.body));
    expect(sent.bank_version).toBe("adult-v2");
    expect(sent.answers.scenarios).toEqual(Object.fromEntries(ADULT.scenarios.map((s) => [s.id, { most: s.options[0].id, least: s.options[2].id }])));
  });
});

describe("2. Invite someone who knows Violet", () => {
  it.each([
    ["an email already sent", "/wired/results?utm_source=email&utm_content=blueprint_delivery"],
    ["a new email", `/wired/results?utm_source=email&utm_content=blueprint_delivery#invite=${VIOLET}`],
  ])("from %s: the invite form leads the page, once, above her own questions", async (_n, url) => {
    at(url);
    serve([kid(VIOLET, "Violet")]);
    render(<WiredResults />);
    const h = await screen.findByText("Invite someone who knows Violet");
    expect(screen.getAllByText("Invite someone who knows Violet")).toHaveLength(1);
    expect(before(h, document.getElementById("own-questions")!)).toBe(true);
    expect(before(h, screen.getByText("How God wired Violet"))).toBe(true);
    expect(screen.getByText(/send them their own short survey about Violet/)).toBeTruthy();
  });

  it("opens on the child the email was about", async () => {
    at(`/wired/results#invite=${BEN}`);
    serve([kid(VIOLET, "Violet"), kid(BEN, "Ben")]);
    render(<WiredResults />);
    expect(await screen.findByText("Invite someone who knows Ben")).toBeTruthy();
    expect(screen.getByText("How God wired Ben")).toBeTruthy();
  });

  it("any other visit is unchanged: her own questions first, the invite form at the bottom", async () => {
    at("/wired/results?utm_content=family_map_delivery");
    serve([kid(VIOLET, "Violet")]);
    render(<WiredResults />);
    const h = await screen.findByText("Invite someone who knows Violet");
    expect(before(document.getElementById("own-questions")!, h)).toBe(true);
    expect(before(screen.getByText("How God wired Violet"), h)).toBe(true);
  });

  it("a child in the link who isn't on the page never opens another child's invite form first", async () => {
    at(`/wired/results#invite=${BEN}`);
    serve([kid(VIOLET, "Violet")]);
    render(<WiredResults />);
    const h = await screen.findByText("Invite someone who knows Violet");
    expect(before(screen.getByText("How God wired Violet"), h)).toBe(true);
  });

  it("a child who can't have invites yet shows the normal page", async () => {
    at("/wired/results#invite");
    serve([kid(VIOLET, "Violet", false)]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Violet")).toBeTruthy();
    expect(screen.queryByText("Invite someone who knows Violet")).toBeNull();
  });
});

describe("the other email buttons land on their own part of the page, for the child the email was about", () => {
  const RATERS = [{ role: "mom", label: null, scores, top3: ["maker"] }, { role: "observer", label: "Grandparent", scores, top3: ["maker"] }];
  const scrolled: string[] = [];
  beforeEach(() => { scrolled.length = 0; Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id); }; });

  it.each([
    ["teen_answered", "views"], ["pdf_update", "views"], ["email_4", "blueprint"], ["email_9", "blueprint"], ["email_6", "family-map"],
  ])("%s -> %s", async (utm, id) => {
    at(`/wired/results?utm_source=email&utm_content=${utm}#child=${BEN}`);
    serve([{ ...kid(VIOLET, "Violet"), raters: RATERS }, { ...kid(BEN, "Ben"), raters: RATERS }]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    await waitFor(() => expect(scrolled).toContain(id));
    expect(document.getElementById(id)).toBeTruthy();
    expect(new Set(scrolled)).toEqual(new Set([id]));
  });

  it("an email already sent (no child in the link) opens the child who has two views", async () => {
    at("/wired/results?utm_content=pdf_update");
    serve([kid(VIOLET, "Violet"), { ...kid(BEN, "Ben"), raters: RATERS }]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    await waitFor(() => expect(scrolled).toContain("views"));
  });

  it("the child the email was about is picked even when that part isn't there for them; then no jump", async () => {
    at(`/wired/results?utm_content=teen_answered#child=${BEN}`);
    serve([{ ...kid(VIOLET, "Violet"), raters: RATERS }, kid(BEN, "Ben")]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    expect(scrolled).toEqual([]);
  });

  it("an old Blueprint email in a family with two children never jumps to the wrong child's buy box", async () => {
    at("/wired/results?utm_content=email_4");
    serve([kid(VIOLET, "Violet"), kid(BEN, "Ben")]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Violet")).toBeTruthy();
    expect(scrolled).toEqual([]);
  });

  it("the second scroll is dropped once she starts to move", async () => {
    at("/wired/results?utm_content=email_6");
    serve([kid(VIOLET, "Violet")]);
    render(<WiredResults />);
    await waitFor(() => expect(scrolled).toEqual(["family-map"]));
    fireEvent.wheel(window);
    await new Promise((r) => setTimeout(r, 1000));
    expect(scrolled).toEqual(["family-map"]);
  });

  it("straight from the quiz (#child= and no email) it opens on the child just finished, at the top", async () => {
    at(`/wired/results#child=${BEN}`);
    serve([kid(VIOLET, "Violet"), kid(BEN, "Ben")]);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    expect(scrolled).toEqual([]);
  });

  it("a plain results email picks the child and stays at the top; no email at all changes nothing", async () => {
    at(`/wired/results?utm_content=email_2#child=${BEN}`);
    serve([kid(VIOLET, "Violet"), kid(BEN, "Ben")]);
    const { unmount } = render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    unmount();
    at("/wired/results");
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Violet")).toBeTruthy();
    expect(scrolled).toEqual([]);
  });

  it("buying is closed (a tester): no Blueprint box to land on, so the page just opens", async () => {
    at("/wired/results?utm_content=email_4");
    serve([kid(VIOLET, "Violet")], { has_family_map: false, own_questions_answered: false, buy_closed: true } as never);
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Violet")).toBeTruthy();
    expect(scrolled).toEqual([]);
  });
});

describe("an invited adult reads the child's name, never \"your child\"", () => {
  it.each(["k2-v2", "g35-v2", "g68-v2", "g912-v2"])("%s", (v) => {
    const set = publicBank(JSON.parse(readFileSync(`supabase/functions/_shared/wired-banks/${v}.json`, "utf8")) as Bank);
    const out = forObserver(set, "Violet");
    const text = JSON.stringify(out);
    expect(text).not.toMatch(/your (child|teen)\b/i);
    expect(text).toContain("Violet");
    expect(out.scenarios.map((s) => [s.id, s.options.map((o) => o.id)])).toEqual(set.scenarios.map((s) => [s.id, s.options.map((o) => o.id)]));
    expect(out.version).toBe(set.version);
    expect(forObserver(set, " ")).toBe(set);
  });
  it("keeps possessives and odd names", () => {
    expect(forObserver({ a: "Your child is most likely to...", b: "your child's room" }, "$& Jo")).toEqual({ a: "$& Jo is most likely to...", b: "$& Jo's room" });
  });
});
