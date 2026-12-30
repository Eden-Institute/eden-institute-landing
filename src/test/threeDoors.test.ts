// The three-door site (Camila 2026-12-29): the guide's rules, the quiz button's two states, and the pages' own links.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_QUESTIONS, guideSteps, questionsFor, recommend, type Answers } from "../../web/lib/startGuide";
import { WIRED_TESTER_DOOR, wiredDoor, wiredOpenDoor } from "../../web/lib/wiredDoor";
import { WIRED_IS_PUBLIC } from "../../web/lib/wiredButtons";

const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const opts = (id: string) => GUIDE_QUESTIONS.find((q) => q.id === id)!.options.map((o) => o.value);

/** Every way through the guide, grades skipped when there are no kids at home. */
const paths: Answers[] = opts("need").flatMap((need) =>
  opts("home").flatMap((home) =>
    (home === "none" ? [undefined] : opts("ages")).flatMap((ages) => opts("start").map((start) => ({ need, home, ages, start }))),
  ),
);
const EDENS = ["starter", "starterSeedlings", "freeWeek"];
const KID_STEPS = [...EDENS, "wired", "ubdIntro", "finder", "herbActivity"];

describe("Where do I start?", () => {
  it("gives every path two different steps that exist", () => {
    expect(paths).toHaveLength(4 * (3 * 4 + 1) * 3);
    const steps = guideSteps(wiredDoor("start_guide"));
    for (const a of paths) {
      const [first, second] = recommend(a);
      expect(steps[first], JSON.stringify(a)).toBeDefined();
      expect(steps[second], JSON.stringify(a)).toBeDefined();
      expect(first, JSON.stringify(a)).not.toBe(second);
    }
  });
  it("uses every step, so none is dead copy", () => {
    expect([...new Set(paths.flatMap(recommend))].sort()).toEqual(Object.keys(guideSteps(wiredDoor("start_guide"))).sort());
  });
  it("skips the grades question and every kids step when there are no school-age kids at home", () => {
    expect(questionsFor({ home: "none" }).map((q) => q.id)).toEqual(["need", "home", "start"]);
    for (const a of paths.filter((x) => x.home === "none" && x.need !== "curriculum")) for (const s of recommend(a)) expect(KID_STEPS).not.toContain(s);
  });
  it("never sends a mom whose kids are staying in school to the homeschool quiz", () => {
    for (const a of paths.filter((x) => x.home === "school")) expect(recommend(a), JSON.stringify(a)).not.toContain("wired");
  });
  it("offers Eden's Table only to a mom who asked for something to teach with, and never for 6th grade up", () => {
    for (const a of paths) {
      if (a.need !== "curriculum" || a.ages === "g6") for (const s of recommend(a)) expect(EDENS, JSON.stringify(a)).not.toContain(s);
    }
  });
  it("answers 'something free' with a free first step", () => {
    for (const a of paths.filter((x) => x.start === "free")) expect(["book", "starter", "starterSeedlings"]).not.toContain(recommend(a)[0]);
  });
});

describe("the quiz button", () => {
  it("invites testers until the launch switch, then opens the quiz", () => {
    expect(wiredDoor("education_page", false)).toBe(WIRED_TESTER_DOOR);
    expect(wiredDoor("education_page")).toEqual(WIRED_IS_PUBLIC ? wiredOpenDoor("education_page") : WIRED_TESTER_DOOR);
    expect(WIRED_TESTER_DOOR.href).toBe("/wired/pilot");
    for (const p of ["education_page", "free_resources", "start_guide"] as const) expect(wiredDoor(p, true).href).toBe(`/wired?p=${p}`);
  });
  it("tells Camila's story once on the homepage", () => {
    expect(readFileSync("web/pages/index.astro", "utf8").match(/I'm Camila/g)).toHaveLength(1);
  });
});

describe("the new pages", () => {
  const PAGES = ["index", "family-health", "my-childs-education", "where-to-start", "free-resources", "meet-camila"];
  const sources = PAGES.map((n) => [n, read(`web/pages/${n}.astro`)] as const);
  const copy = [...sources, ["startGuide", read("web/lib/startGuide.ts")], ["wiredDoor", read("web/lib/wiredDoor.ts")]] as const;

  it("carry no em dash in the copy, no tag on our own links, and no preorder", () => {
    for (const [n, s] of copy) {
      const text = s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
      expect(text, n).not.toMatch(/\u2014/);
      expect(text, n).not.toMatch(/utm_/);
      expect(text, n).not.toMatch(/pre-?order/i);
    }
  });
  it("link only to pages that exist", () => {
    const SPA = ["/assessment", "/apothecary"];
    let checked = 0;
    for (const [n, s] of copy) {
      for (const [, href] of s.matchAll(/href(?:=|: )"(\/[^"#?]*)/g)) {
        if (href === "/" || SPA.includes(href)) continue;
        const base = `web/pages${href}`;
        expect(existsSync(`${base}.astro`) || existsSync(`${base}/index.astro`), `${n} -> ${href}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });
});
