// /homeschool: both $39 links open the Starter page directly (2026-12-16, Lane 2, conversion first).
// From 9/24 (#562) they scrolled to the band chooser; 4 of 6 hero taps since Oct 17 never reached a Starter page.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("web/pages/homeschool.astro", "utf8");
const starterPage = readFileSync("web/pages/starter.astro", "utf8");
const hrefOf = (cta: string) => {
  const m = page.match(new RegExp(`<a href="([^"]+)" data-cta="${cta}"`));
  return m?.[1];
};

describe("/homeschool $39 door", () => {
  it("the hero $39 button opens /starter, like the $249 button opens /books", () => {
    expect(hrefOf("homeschool-hero-starter")).toBe("/starter");
    expect(hrefOf("homeschool-hero-books")).toBe("/books");
  });

  it("the pricing section's $39 link opens /starter too", () => {
    expect(hrefOf("homeschool-pricing-starter")).toBe("/starter");
  });

  it("the band-chooser jump stays for families who are not sure", () => {
    expect(hrefOf("homeschool-hero-bands")).toBe("#choose-band");
  });

  it("/starter still points grade 3-5 families on, so the Sprouts landing is safe", () => {
    expect(starterPage).toContain('href="/starter/seedlings" data-cta="starter-hero-seedlings"');
    expect(starterPage).toContain('href="#older-kids" data-cta="starter-hero-older-kids"');
  });
});
