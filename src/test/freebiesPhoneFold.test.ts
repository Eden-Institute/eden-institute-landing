// /freebies on a phone (L2 2026-12-18, COORD item 2): at 390x844 the Seedlings "Week 1 · Free" button started at
// 832px and was cut off at the fold while Seedlings sign-ups fell 8 -> 3. The hero's phone spacing was tightened so
// BOTH buttons sit above the fold; md: classes keep the desktop spacing exactly as before. This pins those classes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("web/pages/freebies.astro", "utf8");
const hero = src.slice(src.indexOf("§1 Hero"), src.indexOf('id="get-free"'));

describe("/freebies hero fits both Week 1 buttons on a phone", () => {
  it("phone spacing is tight, desktop spacing unchanged", () => {
    expect(hero).toContain('class="relative overflow-hidden pt-8 pb-16 md:py-28 px-6"');
    expect(hero).toContain("uppercase mb-4 md:mb-6");
    expect(hero).toContain("leading-tight mb-4 md:mb-6");
    expect(hero).toContain("mx-auto my-5 md:my-8");
    expect((hero.match(/mx-auto mb-5 md:mb-8 leading-relaxed/g) ?? []).length).toBe(2);
    expect(hero).not.toMatch(/\spy-20\s/);
  });
  it("the two Week 1 buttons still come right after the hero copy", () => {
    expect(src.indexOf("<DualLeadMagnetCTAs")).toBeGreaterThan(src.indexOf("Not a science person?"));
    expect(src.indexOf("<DualLeadMagnetCTAs")).toBeLessThan(src.indexOf("Here is what Week 1 looks like"));
  });
});
