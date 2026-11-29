import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  UBD, UBD_AUTHOR, UBD_BACK_COVER, UBD_CLOSER, UBD_FAQ, UBD_HEADLINE, UBD_INTRO_ATTRS, UBD_PARTS, UBD_SOURCE,
  UBD_STEPS, UBD_TEASER, UBD_WIRINGS, UBD_YOULL,
} from "../../web/lib/unschooledBook";
import { buildUnschooledIntroEmail } from "../../supabase/functions/_shared/welcome-email-templates";

const allCopy = JSON.stringify([
  UBD, UBD_AUTHOR, UBD_BACK_COVER, UBD_CLOSER, UBD_FAQ, UBD_HEADLINE, UBD_INTRO_ATTRS, UBD_PARTS, UBD_STEPS,
  UBD_TEASER, UBD_WIRINGS, UBD_YOULL,
]);
const page = readFileSync("web/pages/unschooled-by-design.astro", "utf8");
const introPage = readFileSync("web/pages/unschooled-by-design/introduction.astro", "utf8");
const introMd = readFileSync("web/lib/books/unschooled-introduction.md", "utf8").replace(/\r\n/g, "\n");

describe("Unschooled by Design coming-soon page", () => {
  it("has 17 chapters in three parts and nine wirings", () => {
    expect(UBD_PARTS.flatMap((p) => p.chapters)).toHaveLength(17);
    expect(UBD_WIRINGS).toHaveLength(9);
    expect(UBD_STEPS).toHaveLength(4);
  });

  it("is not a sales page: no price, no buy, no preorder, no exact date", () => {
    for (const text of [allCopy, page]) {
      expect(text).not.toMatch(/\$\d/);
      expect(text).not.toMatch(/preorder|pre-order|buy now|add to cart/i);
      expect(text).not.toMatch(/(January|February|March|April|May|June) \d/);
    }
  });

  it("never links the dark quiz", () => {
    for (const text of [allCopy, page, introPage, introMd]) expect(text).not.toMatch(/\/wired/);
  });

  it("uses no em dashes", () => {
    for (const text of [allCopy, page, introPage, introMd]) expect(text).not.toContain("—");
  });

  it("every sign-up button uses the unschooled_intro source", () => {
    expect(UBD_SOURCE).toBe("unschooled_intro");
    expect(UBD_INTRO_ATTRS["data-waitlist-source"]).toBe(UBD_SOURCE);
    expect((page.match(/\{\.\.\.intro\}/g) ?? []).length).toBe(3);
  });

  it("the web Introduction is the approved text without its notes", () => {
    expect(introMd).toContain("Picture a Tuesday in October.");
    expect(introMd).toContain("Let's begin there.");
    expect(introMd).not.toMatch(/## Sources|APPROVED by Camila|\[LINK \+ QR/);
    expect(introPage).toContain("noindex={true}");
    expect(introMd).toMatch(/^---\n[\s\S]*freeWeekOffer: false[\s\S]*?\n---\n/);
  });
});

describe("Introduction email", () => {
  it("links the Introduction PAGE, never a PDF", () => {
    const { subject, html } = buildUnschooledIntroEmail("Jane");
    expect(subject).toBe("Your free Introduction to Unschooled by Design");
    expect(html).toContain("https://edeninstitute.health/unschooled-by-design/introduction");
    expect(html).not.toMatch(/\.pdf/);
    expect(html).not.toContain("—");
    expect(html).not.toMatch(/\$\d/);
  });
});
