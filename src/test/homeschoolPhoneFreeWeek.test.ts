// /homeschool hero: the $39 Starter leads at every width (Camila 2026-12-29, "Yes, lead with $39"). The whole year is
// the smaller link under it and the free week is last. This replaces the 2026-12-16 phone hero, where the free week led.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("web/pages/homeschool.astro", "utf8").replace(/\r\n/g, "\n");
const hero = page.slice(page.indexOf('<div id="early-access"'), page.indexOf("<BandChooser"));

describe("/homeschool hero", () => {
  it("orders the ways in: $39, whole year, free week", () => {
    const at = ["homeschool-hero-starter\"", "homeschool-hero-books\"", "homeschool-hero-online\""].map((c) => hero.indexOf(`data-cta="${c}`));
    const free = hero.indexOf("data-hero-free-week");
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at, free]).toEqual([...at, free].sort((a, b) => a - b));
  });
  it("has one filled button, and it is the $39 one", () => {
    expect(hero.match(/buttonVariants\(/g)).toHaveLength(1);
    expect(hero).toContain(">Start our first 9 weeks, $39</a>");
  });
  it("shows the free week at every width, opening each band's own pop-up", () => {
    const line = hero.slice(hero.lastIndexOf("<p", hero.indexOf("data-hero-free-week")));
    expect(line.slice(0, line.indexOf(">"))).not.toMatch(/hidden/);
    expect(line).toContain("data-cta={`homeschool-hero-${f.band}-free`}");
    expect(line).toContain("data-waitlist-form-name={`homeschool_hero_${f.band}_week1`}");
  });
});
