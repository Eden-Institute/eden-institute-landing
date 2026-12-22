// Wired quiz v2 (2026-12-09, item 7): the new top of the results page, in the approved order, from wired-results'
// `home` + `pair_blurb`; the deeper copy is the approved text word for word (docs/wired-copy/Wired_Quiz_v2_Results_Copy.md,
// approved 12/9 19:12 CT); an older server (no `home`) renders exactly as before.
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredResults from "../../web/components/islands/WiredResults";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { DEEPER, GROUPS, SHARE_LINK, V2_RESULTS, V2_RESULTS_DRAFT } from "../../web/lib/wiredResultsV2";
import { DOMAINS } from "../../supabase/functions/_shared/wired-engine";

const md = readFileSync(join(__dirname, "..", "..", "docs", "wired-copy", "Wired_Quiz_v2_Results_Copy.md"), "utf8").replace(/\r\n/g, "\n");

const scores = { storyteller: 40, organizer: 30, designer: 85, maker: 90, psalmist: 20, connector: 50, ponderer: 10, cultivator: 70, seeker: 5 };
const child = {
  child_id: "c1", nickname: "Lily", grade: 4, unlocked: true, scores, top3: ["maker", "designer", "cultivator"], renaissance: false,
  tip_first: "low_prep", approach: { fits: [{ approach: "unit_study", room_for: ["maker", "designer"] }], already_there: false, her_approach: null },
  matches: [], coming_soon: [], offers: { blueprint: true, family_map: false },
};
const PAIR = "Space and hands together: [Nickname] may love building, crafting and making things look just right. Models, sewing, woodworking and art projects with real materials fit well.";

function serve(c: unknown) {
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(
    JSON.stringify(String(url).includes("wired-results") ? { first_name: "Sarah", children: [c] } : {}), { status: String(url).includes("wired-results") ? 200 : 500 },
  ))));
}

beforeEach(() => { localStorage.clear(); localStorage.setItem(RESULTS_KEY, "TOKEN123"); window.history.replaceState(null, "", "/wired/results"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("wired v2 results copy", () => {
  it("every deeper block is the approved text, word for word", () => {
    for (const d of DOMAINS) {
      for (const [k, v] of Object.entries(DEEPER[d])) {
        expect(md.includes(v.replace(/\{name\}/g, "[Nickname]")), `${d}.${k}`).toBe(true);
      }
    }
    expect(GROUPS.map((g) => [g.name, g.wirings])).toEqual([
      ["Thinkers", ["storyteller", "organizer", "designer"]],
      ["Doers", ["maker", "psalmist", "connector"]],
      ["Wonderers", ["ponderer", "cultivator", "seeker"]],
    ]);
    // Open to everyone (the launch switch): the card and the copied link are the quiz itself, never the tester sign-up.
    expect(SHARE_LINK).toBe("https://edeninstitute.health/wired?utm_source=results_share&utm_medium=referral&utm_campaign=learner_quiz&utm_content=share_card");
    expect(V2_RESULTS_DRAFT.cardFooter).toBe("edeninstitute.health/wired");
  });
});

describe("wired v2 results page", () => {
  it("home + side: headline, Is this, side + pair blurb, asking, needs, hard day, wheel, Wired like, in that order", async () => {
    serve({ ...child, home: { kind: "home", wiring: "maker", side: "designer", by: "portrait" }, pair_blurb: PAIR });
    render(<WiredResults />);
    const headline = await screen.findByTestId("v2-headline");
    expect(headline.textContent).toBe("Lily is a Maker, right now.");
    const order = [
      "Lily is a Maker, right now.",
      "Is this Lily?",
      "A Maker with a Designer side",
      "What Lily is quietly asking",
      "What Lily needs to hear from you",
      "On a hard day",
      "Lily's wiring wheel",
      "Wired like Lily",
    ].map((t) => screen.getByText(t));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `${i}`).toBeTruthy();
    }
    expect(screen.getByText(DEEPER.maker.isThis.replace("{name}", "Lily"))).toBeTruthy();
    expect(screen.getByText(PAIR.replace("[Nickname]", "Lily"))).toBeTruthy();
    expect(screen.getByText(DEEPER.maker.wiredLike)).toBeTruthy();
    // The approved sections that were there before still follow.
    const wiredLike = screen.getByText("Wired like Lily");
    const top3Heading = screen.getByText("Lily's top 3 wirings");
    expect(wiredLike.compareDocumentPosition(top3Heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("img", { name: /Lily is a Maker/ })).toBeTruthy();
  });

  it("a blend: the blend headline and the pair blurb, no side line", async () => {
    serve({ ...child, home: { kind: "blend", wirings: ["maker", "designer"] }, pair_blurb: PAIR });
    render(<WiredResults />);
    expect((await screen.findByTestId("v2-headline")).textContent).toBe("Lily is a Maker-Designer blend, right now.");
    expect(screen.queryByText("A Maker with a Designer side")).toBeNull();
    expect(screen.getByText(PAIR.replace("[Nickname]", "Lily"))).toBeTruthy();
  });

  it("Renaissance: the approved Renaissance line stays, no headline; deeper sections for the top 1", async () => {
    serve({ ...child, renaissance: true, home: { kind: "renaissance" }, pair_blurb: null });
    render(<WiredResults />);
    await screen.findByText("Is this Lily?");
    expect(screen.queryByTestId("v2-headline")).toBeNull();
    expect(screen.getByText(/has a Renaissance profile/)).toBeTruthy();
    expect(screen.getByText(DEEPER.maker.hardDay)).toBeTruthy();
  });

  it("an older server (no home): exactly the page as before, no v2 block", async () => {
    serve(child);
    render(<WiredResults />);
    await screen.findByText("Lily's top 3 wirings");
    expect(screen.queryByText("Is this Lily?")).toBeNull();
    expect(V2_RESULTS.isThisHeading).toBe("Is this {name}?");
  });
});

// 2026-12-12 (Camila): "a Organizer" -> "an Organizer", in the headline and the side line under it.
describe("an Organizer reads right", () => {
  it.each([
    ["organizer", "maker", "Lily is an Organizer, right now.", "An Organizer with a Maker side"],
    ["maker", "organizer", "Lily is a Maker, right now.", "A Maker with an Organizer side"],
    ["maker", "designer", "Lily is a Maker, right now.", "A Maker with a Designer side"],
  ])("%s with %s", async (wiring, side, headline, line) => {
    const { default: WiredHomeBlock } = await import("../../web/components/islands/WiredHomeBlock");
    render(<WiredHomeBlock name="Lily" home={{ kind: "home", wiring, side, by: "portrait" } as never} pairBlurb={null} top3={["organizer", "maker", "designer"] as never} />);
    expect(screen.getByTestId("v2-headline").textContent).toBe(headline);
    expect(screen.getByText(line)).toBeTruthy();
  });
});
