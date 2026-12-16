// /homeschool on phones: Week 1 free is the first full button (2026-12-16, Camila's tap in the SEO chat,
// "Yes, L2 builds it"). Desktop keeps its text line. Same pop-up triggers + data-cta names on both.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("web/pages/homeschool.astro", "utf8").replace(/\r\n/g, "\n");
const hero = page.slice(page.indexOf('<div id="early-access"'), page.indexOf("<BandChooser"));

describe("/homeschool phone hero", () => {
  it("puts a phone-only Week 1 free block before the $249 and $39 doors", () => {
    const phone = hero.indexOf("data-phone-free-week");
    expect(phone).toBeGreaterThan(-1);
    expect(hero.slice(hero.lastIndexOf("<div", phone), phone)).toContain('class="md:hidden');
    expect(phone).toBeLessThan(hero.indexOf('data-cta="homeschool-hero-books"'));
    expect(phone).toBeLessThan(hero.indexOf('data-cta="homeschool-hero-starter"'));
    expect(hero).toContain(">Try Week 1 free</p>");
  });

  it("the phone buttons are full eden buttons that open the same band pop-ups with the same data-cta", () => {
    const block = hero.slice(hero.indexOf("data-phone-free-week"), hero.indexOf('<div class="grid gap-3 sm:grid-cols-2'));
    expect(block).toContain('buttonVariants({ variant: "eden", size: "xl" })');
    expect(block).toContain("data-cta={`homeschool-hero-${f.band}-free`}");
    expect(block).toContain("data-waitlist-form-name={`homeschool_hero_${f.band}_week1`}");
  });

  it("the desktop text line stays, hidden on phones", () => {
    expect(hero).toMatch(/<p class="hidden md:block[^"]*"[^>]*>\n\s*Or try Week 1 free:/);
  });

  it("$249 is outlined on phones only; desktop keeps it filled", () => {
    const books = hero.slice(hero.indexOf('data-cta="homeschool-hero-books"'), hero.indexOf("Get the printed year now"));
    expect(books).toContain('variant: "eden"');
    expect(books).toContain("max-md:bg-transparent");
    expect(books).toContain("max-md:border-eden-forest");
    // Hover on phones fills like the $39 outline button, not forest-light under forest text (review 12/16).
    expect(books).toContain("max-md:hover:bg-eden-forest max-md:hover:text-eden-parchment");
  });
});
