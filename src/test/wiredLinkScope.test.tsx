// 2026-12-15 privacy fix (ticket "Wired results link hole"): the quiz screen may open only the child just finished.
//   1. A repeat quiz sent without her own private link: wired-submit answers 409 with NO link. The page shows the DRAFT
//      line (LINK_SCOPE_DRAFT.alreadyHaveResults), keeps nothing on the device and never goes to the results page.
//      (Before the fix the 409 carried the whole family's link and the page opened it.)
//   2. A one-child link with other children on file: the results page adds LINK_SCOPE_DRAFT.allChildrenByEmail, for an
//      unlocked and a locked child; a family link (no more_children) shows no such line.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredQuiz from "../../web/components/islands/WiredQuiz";
import WiredResults from "../../web/components/islands/WiredResults";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { FAMILY_QUESTIONS, LINK_SCOPE_DRAFT, RANKING, RESULTS, SCREENS } from "../../web/lib/wiredCopy";

const BANK = {
  version: "g35-v1", instructions: "Pick the one that sounds most like your child.", frequency_stem: "How often does your child...",
  scale: { points: 5, labels: ["Never", "Rarely", "Sometimes", "Often", "Always"] },
  scenarios: [{ id: "g35-s01", prompt: "On a free afternoon...", options: [{ id: "g35-s01-a", text: "Builds something" }, { id: "g35-s01-b", text: "Reads" }] }],
  frequency: [{ id: "g35-f01", text: "ask why" }],
};
const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/wired"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the quiz, a repeat quiz sent without her own link", () => {
  it("shows the DRAFT line with the nickname and email, keeps no link, never opens results", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, href: window.location.href, pathname: "/wired", search: "", hash: "", assign });
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (String(url).includes("wired-bank")) return ok(BANK);
      if (String(url).includes("wired-submit")) return ok({ status: "already_completed", emailed: true }, 409);
      return ok({});
    }));
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByText(SCREENS.welcomeButton));
    fireEvent.change(screen.getByLabelText(SCREENS.nicknameLabel), { target: { value: "Lily" } });
    fireEvent.change(screen.getByLabelText(SCREENS.gradeLabel), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: SCREENS.next }));
    fireEvent.click(await screen.findByRole("button", { name: "Builds something" }));
    fireEvent.click(await screen.findByRole("button", { name: "Often" }));
    for (const q of FAMILY_QUESTIONS) {
      await screen.findByText(q.question);
      fireEvent.click(screen.getByRole("button", { name: q.options[1]?.[1] ?? q.options[0][1] }));
    }
    fireEvent.click(await screen.findByText(RANKING.skip));
    fireEvent.change(await screen.findByLabelText(RESULTS.emailLabel), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: RESULTS.emailButton }));
    expect(await screen.findByText(
      "You already have results for Lily this school year. We just emailed your private link to mom@example.com.",
    )).toBeTruthy();
    expect(localStorage.getItem(RESULTS_KEY)).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByText(/We could not save your answers/)).toBeNull();
  });
});

describe("the results page, a one-child link", () => {
  const kid = { child_id: "c9", nickname: "Zed", grade: 5, unlocked: true, scores: { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 }, top3: ["maker", "designer", "cultivator"], renaissance: false, tip_first: "low_prep", matches: [], coming_soon: [], offers: { blueprint: true, family_map: true } };
  const serve = (results: Record<string, unknown>) => vi.stubGlobal("fetch", vi.fn((url: string) =>
    String(url).includes("wired-results") ? ok(results) : ok({ matches: [], budget_filter_offered: true })));

  it("other children on file: results as usual, plus the DRAFT line pointing to the emailed link", async () => {
    window.history.replaceState(null, "", "/wired/results");
    localStorage.setItem(RESULTS_KEY, "ONE_CHILD");
    serve({ first_name: null, children: [kid], family_map_upgrade: null, has_family_map: false, own_questions_answered: false, link_scope: "child", more_children: true });
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Zed")).toBeTruthy();
    expect(screen.getByText(LINK_SCOPE_DRAFT.allChildrenByEmail)).toBeTruthy();
    expect(LINK_SCOPE_DRAFT.allChildrenByEmail).toBe("To see all your children together, open the private link we emailed you.");
  });

  it("a locked child with other children on file gets the line too", async () => {
    window.history.replaceState(null, "", "/wired/results");
    localStorage.setItem(RESULTS_KEY, "ONE_CHILD");
    serve({ children: [{ child_id: "c9", nickname: "Zed", grade: 5, unlocked: false, preview: { top_wiring: "maker" }, offers: { blueprint: true, family_map: true } }], link_scope: "child", more_children: true });
    render(<WiredResults />);
    expect(await screen.findByText(/Zed's top wiring is Maker\./)).toBeTruthy();
    expect(screen.getByText(LINK_SCOPE_DRAFT.allChildrenByEmail)).toBeTruthy();
  });

  it("her family link (no more_children): no such line", async () => {
    window.history.replaceState(null, "", "/wired/results");
    localStorage.setItem(RESULTS_KEY, "FAMILY");
    serve({ first_name: "Sarah", children: [kid] });
    render(<WiredResults />);
    expect(await screen.findByText("How God wired Zed")).toBeTruthy();
    expect(screen.queryByText(LINK_SCOPE_DRAFT.allChildrenByEmail)).toBeNull();
  });
});
