// Wired quiz v2 (2026-12-09, item 6): [Nickname]'s turn on the results page (grades 3-5). The approved privacy line
// sits under the button; 9 "Would you rather...?" rounds, one tap each, go only to wired-kid with her results token;
// once done, "What you see / What [Nickname] says" shows beside her results, never blended.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredResults from "../../web/components/islands/WiredResults";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { KID_PRIVACY_LINE } from "../../web/lib/wiredResultsV2";

const scores = { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 };
const child = {
  child_id: "c1", nickname: "Lily", grade: 4, unlocked: true, scores, top3: ["maker", "designer", "cultivator"], renaissance: false,
  tip_first: "low_prep", approach: { fits: [], already_there: false, her_approach: null },
  matches: [], coming_soon: [], offers: { blueprint: true, family_map: false },
  home: { kind: "home", wiring: "maker", side: "designer", by: "portrait" }, pair_blurb: null,
};
const ROUNDS = Array.from({ length: 9 }, (_, i) => ({ id: `g35k-r${i + 1}`, options: [{ id: `g35k-r${i + 1}a`, text: `first ${i + 1}` }, { id: `g35k-r${i + 1}b`, text: `second ${i + 1}` }, { id: `g35k-r${i + 1}c`, text: `third ${i + 1}` }] }));

function serve(c: unknown) {
  const f = vi.fn((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("wired-results")) return Promise.resolve(new Response(JSON.stringify({ first_name: "Sarah", children: [c] }), { status: 200 }));
    if (u.includes("wired-kid")) {
      const b = JSON.parse(String(init?.body));
      if (b.action === "bank") return Promise.resolve(new Response(JSON.stringify({ version: "g35-kid-v1", prompt: "Would you rather...?", rounds: ROUNDS }), { status: 200 }));
      return Promise.resolve(new Response(JSON.stringify({ status: "ok", top3: ["psalmist", "maker", "seeker"] }), { status: 200 }));
    }
    return Promise.resolve(new Response("{}", { status: 500 }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem(RESULTS_KEY, "TOKEN123"); window.history.replaceState(null, "", "/wired/results"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("wired v2: [Nickname]'s turn", () => {
  it("the button with the approved privacy line, 9 rounds, then What you see / What Lily says", async () => {
    const f = serve({ ...child, kid_turn_allowed: true, kid_turn: null });
    render(<WiredResults />);
    const button = await screen.findByRole("button", { name: "Want to hear what Lily says?" });
    expect(screen.getByText(KID_PRIVACY_LINE.replace("{name}", "Lily"))).toBeTruthy();
    expect(KID_PRIVACY_LINE).toBe("You read the choices aloud and tap what {name} picks, on your own device. We save only those taps with your family's results, the same way we save yours.");
    fireEvent.click(button);
    for (let i = 1; i <= 9; i++) {
      await screen.findByText(`${i} of 9`);
      fireEvent.click(screen.getByRole("button", { name: `second ${i}` }));
    }
    expect(await screen.findByText("What Lily says")).toBeTruthy();
    expect(screen.getByText("What you see")).toBeTruthy();
    const seeSays = document.querySelector('[data-v2="see-says"]')!;
    expect(Array.from(seeSays.querySelectorAll("ol")).map((ol) => ol.textContent)).toEqual(["MakerDesignerCultivator", "PsalmistMakerSeeker"]);
    const submit = f.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit | undefined)?.body ?? "{}"))).find((b) => b.action === "submit");
    expect(submit.token).toBe("TOKEN123");
    expect(submit.child_id).toBe("c1");
    expect(Object.keys(submit.picks)).toHaveLength(9);
    expect(submit.picks["g35k-r3"]).toBe("g35k-r3b");
    // Nothing about the child goes with it: no nickname, no grade.
    expect(JSON.stringify(submit)).not.toMatch(/Lily|grade/);
  });

  it("already done: the side by side straight away; not allowed (grade 6+ or locked): nothing", async () => {
    serve({ ...child, kid_turn_allowed: true, kid_turn: { top3: ["seeker", "maker", "designer"] } });
    render(<WiredResults />);
    expect(await screen.findByText("What Lily says")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Want to hear what Lily says?" })).toBeNull();
    cleanup();
    serve({ ...child, grade: 7, kid_turn_allowed: false, kid_turn: null });
    render(<WiredResults />);
    await screen.findByText("Is this Lily?");
    expect(screen.queryByRole("button", { name: "Want to hear what Lily says?" })).toBeNull();
  });
});
