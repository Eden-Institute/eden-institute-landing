// 2026-12-23: back from Stripe (paid or cancelled) the results page reopened on the oldest child, even when she
// had been buying for a younger one. The page now remembers, for this tab only, the child she was looking at.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredResults, { keepBuyChild, takeBuyChild } from "../../web/components/islands/WiredResults";
import { RESULTS_KEY } from "../../web/lib/wiredApi";

const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
const kid = (child_id: string, nickname: string) => ({ child_id, nickname, grade: 5, unlocked: true, scores: { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 }, top3: ["maker", "designer", "cultivator"], renaissance: false, tip_first: "low_prep", matches: [], coming_soon: [], raters: [], offers: {} });
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const serve = () => vi.stubGlobal("fetch", vi.fn((url: string) =>
  String(url).includes("wired-results") ? ok({ first_name: "Sarah", children: [kid(A, "Ava"), kid(B, "Ben")] }) : ok({ matches: [], budget_filter_offered: true })));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

describe("results page after a trip to Stripe", () => {
  it("reopens on the child she was buying for, and forgets it after one read", async () => {
    window.history.replaceState(null, "", "/wired/results");
    localStorage.setItem(RESULTS_KEY, "FAMILY");
    keepBuyChild(B);
    serve();
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ben")).toBeTruthy();
    expect(screen.queryByText("How God wired Ava")).toBeNull();
    expect(takeBuyChild()).toBeNull();
  });

  it("with nothing kept, or a child no longer on file, it opens on the first child as before", async () => {
    window.history.replaceState(null, "", "/wired/results");
    localStorage.setItem(RESULTS_KEY, "FAMILY");
    keepBuyChild("33333333-3333-4333-8333-333333333333");
    serve();
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ava")).toBeTruthy();
  });

  it("an email button that names a child wins over the kept one", async () => {
    window.history.replaceState(null, "", `/wired/results#child=${A}`);
    localStorage.setItem(RESULTS_KEY, "FAMILY");
    keepBuyChild(B);
    serve();
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Ava")).toBeTruthy();
  });

  it("keepBuyChild ignores an empty id", () => {
    keepBuyChild(undefined);
    expect(takeBuyChild()).toBeNull();
  });
});

// Wiring pins (review 12/23): the helpers above are only useful if the page and the function call them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("12/23 wiring", () => {
  it("buy() keeps the viewed child right before it leaves for Stripe", () => {
    expect(src("web/components/islands/WiredResults.tsx")).toMatch(/keepBuyChild\(children\[sel\]\?\.child_id\);\s*window\.location\.assign\(data\.url\)/);
  });
  it("wired-pilot holds Survey 1 back in both the status reply and the survey send", () => {
    const s = src("supabase/functions/wired-pilot/index.ts");
    expect(s.match(/await surveyOneOnFamilyLink\(db, grant\.familyId, grant\.childId, /g)?.length).toBe(2);
    expect(s).toContain("survey_on_family_link: true");
    expect(s).toMatch(/kind === "ux" && await surveyOneOnFamilyLink[^\n]*wiredJson\(409/);
  });
  it("the tester page shows the approved emailed-link line instead of a Survey 1 form that would be refused", () => {
    expect(src("web/components/islands/WiredPilot.tsx")).toMatch(/status\?\.next === "ux" && status\.survey_on_family_link\) return card\([^\n]*LINK_SCOPE\.allChildrenByEmail/);
  });
});
