// Online Year mentions (Camila's taps 2026-12-02 13:35 CT via Lane NP): the home page door + hero line and the two
// Eden's Table finder entries name the Online Year, word for word, and the prices they quote match the checkout.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EDEN_TABLE_SHEET_IDS, ONLINE_YEAR_LINE, ONLINE_YEAR_LINKS } from "../../web/lib/curriculumFinder";
import { ONLINE_YEAR_PRICE_CENTS } from "../../supabase/functions/_shared/online-year-checkout";

const dollars = (c: number) => `$${(c / 100).toFixed(0)}`;
const home = readFileSync("web/pages/index.astro", "utf8").replace(/\r\n/g, "\n");
const card = readFileSync("web/components/islands/CurriculumFinder.tsx", "utf8");
const guide = readFileSync("web/pages/curriculum-finder/[slug].astro", "utf8");

describe("Online Year mentions", () => {
  it("finder line is the approved copy and its prices match the checkout", () => {
    expect(ONLINE_YEAR_LINE).toBe("Also online: all 36 weeks in your browser for 12 months, $149 for your first child and $29 for each sibling.");
    expect(ONLINE_YEAR_LINE).toContain(`${dollars(ONLINE_YEAR_PRICE_CENTS.first_child)} for your first child`);
    expect(ONLINE_YEAR_LINE).toContain(`${dollars(ONLINE_YEAR_PRICE_CENTS.sibling)} for each sibling`);
  });

  it("links both Eden's Table entries to their own band page", () => {
    expect(Object.keys(ONLINE_YEAR_LINKS).sort()).toEqual([...EDEN_TABLE_SHEET_IDS].sort());
    expect(ONLINE_YEAR_LINKS.C031).toMatchObject({ text: "See the Sprouts Online Year", href: "/online-year/sprouts" });
    expect(ONLINE_YEAR_LINKS.C032).toMatchObject({ text: "See the Seedlings Online Year", href: "/online-year/seedlings" });
  });

  it("renders on the finder card and on the guide page", () => {
    expect(card).toContain("{ONLINE_YEAR_LINE}");
    expect(guide).toContain("{ONLINE_YEAR_LINE}");
  });

  it("home page carries the three approved home mentions", () => {
    expect(home).toContain('badge: "SPROUTS K-2 + SEEDLINGS 3-5 · PRINTED OR ONLINE"');
    expect(home).toContain(`Printed for $249, or all 36 weeks online for ${dollars(ONLINE_YEAR_PRICE_CENTS.first_child)} a year.`);
    expect(home).toContain("Now online too: all 36 weeks in your browser, $149 a year.");
    // 2026-12-06 (review page BPnhw1JBgfzA5ixJDSjqXL card 1): the hero line links each band's Online Year page.
    expect(home).toContain('<a href="/online-year/sprouts" data-cta="home-hero-online-year-sprouts"');
    expect(home).toContain('<a href="/online-year/seedlings" data-cta="home-hero-online-year-seedlings"');
    expect(home).not.toContain('data-cta="home-hero-online-year"');
  });
});
