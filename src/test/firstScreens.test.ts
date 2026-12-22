// First screens (2026-12-22): one real family quote by the main button, word for word, never twice on a page.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAMILY_QUOTES, HERO_LINES } from "../../web/lib/familyQuotes";
import { esaCopyProblems } from "../../web/lib/esaStates";

const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const PAGES = {
  homeschool: read("web/pages/homeschool.astro"),
  starter: read("web/pages/starter.astro"),
  seedlings: read("web/pages/starter/seedlings.astro"),
  esa: read("web/pages/esa/[state].astro"),
};

describe("first screens", () => {
  it("each short line is cut word for word from exactly one permitted quote", () => {
    for (const line of Object.values(HERO_LINES)) expect(FAMILY_QUOTES.filter((q) => q.quote.includes(line))).toHaveLength(1);
  });
  it("one hero quote per page, before the main button's page section ends, and that person is not quoted again", () => {
    for (const p of Object.values(PAGES)) expect(p.match(/<HeroQuote /g)).toHaveLength(1);
    for (const p of [PAGES.starter, PAGES.seedlings]) {
      expect(p).toContain('<HeroQuote from="amanda"');
      expect(p.indexOf("<HeroQuote ")).toBeLessThan(p.indexOf("<StarterBuyBox "));
      expect(p).toContain('<FamilyQuotes skip={["Amanda"]} />');
    }
    expect(PAGES.homeschool).toContain('<HeroQuote from="lynn"');
    expect(PAGES.homeschool).not.toMatch(/Lynn Benson|biggest takeaway/);
  });
  it("the ESA pages quote Lynn, because Amanda's line has a word those pages may not carry", () => {
    expect(PAGES.esa).toContain('<HeroQuote from="lynn"');
    expect(esaCopyProblems(HERO_LINES.lynn)).toEqual([]);
    expect(esaCopyProblems(HERO_LINES.amanda)).not.toEqual([]);
    expect(PAGES.esa).toContain('id="how-to-buy"');
    expect(PAGES.esa).toContain('id="invoice"');
  });
  it("/learn guides link Google's favorites page for our site, with no Google script", () => {
    const l = read("web/pages/learn/[slug].astro");
    expect(l).toContain("https://www.google.com/preferences/favorites?q=edeninstitute.health");
    expect(l).not.toMatch(/<script[^>]+google/);
  });
});
