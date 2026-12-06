// Starter pages that convert (lane ROI review 2026-12-06, L2 build item 2). Pins:
//   - the five day names on the buy pages are the real Teacher's Guide page names measured from the
//     Lulu print files (CorrectionReportForm WEEK_PAGES.tg), so the page can never drift from the book
//   - each Starter page has ONE buy box (the top one); lower buttons only jump to it
//   - Lynn's words are read from FAMILY_QUOTES, never retyped, and shown once per Starter page
//   - the week block uses the existing Week1Pages pictures (no new image paths)
//   - /books shows the week block too
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const week = read("web/components/WeekAtAGlance.astro");
const correction = read("web/components/islands/CorrectionReportForm.tsx");
const sprouts = read("web/pages/starter.astro");
const seedlings = read("web/pages/starter/seedlings.astro");
const books = read("web/pages/books.astro");

describe("WeekAtAGlance", () => {
  it("names the five days exactly as the printed Teacher's Guide does", () => {
    const tg = correction.slice(correction.indexOf("tg: ["), correction.indexOf("nb: ["));
    for (const [day, what] of [
      ["Monday", "Read-Aloud & Discussion"],
      ["Tuesday", "Discovery"],
      ["Wednesday", "Kitchen Lab"],
      ["Thursday", "History & Art"],
      ["Friday", "Garden & Review"],
    ]) {
      expect(tg).toContain(`label: "${day}, ${what}"`);
      expect(week).toContain(`{ day: "${day}", what: "${what}" }`);
    }
  });

  it("shows only the existing Week 1 pictures and no em dashes in its words", () => {
    expect(week).toContain('import Week1Pages from "./Week1Pages.astro"');
    expect(week).not.toMatch(/<img|\.webp|\.png|\.jpe?g/);
    const markup = week.slice(week.lastIndexOf("---") + 3);
    expect(markup).not.toContain("—");
  });
});

describe.each([
  ["/starter", sprouts, ["starter-olderkids-jump", "starter-bottom-jump"]],
  ["/starter/seedlings", seedlings, ["starter-seedlings-bottom-jump"]],
])("%s", (_path, page, jumpCtas) => {
  it("has one buy box; the lower buttons jump to it and carry no price (a sale week changes it)", () => {
    expect(page.match(/<StarterBuyBox /g)?.length).toBe(1);
    expect(page).toContain('<div id="early-access"');
    const jumps = [...page.matchAll(/href="#early-access" data-cta="([a-z-]+-jump)"[^>]*>([^<]*)</g)];
    expect(jumps.map((m) => m[1])).toEqual(jumpCtas);
    for (const m of jumps) expect(m[2]).toBe("Get the Starter Unit");
    expect(page).toContain('label: "Get the Starter Unit"');
  });

  it("reads Lynn from FAMILY_QUOTES and leaves her out of the quote grid", () => {
    expect(page).toContain('FAMILY_QUOTES.find((q) => q.who.startsWith("Lynn Benson"))');
    expect(page).toContain("{LYNN.quote}");
    expect(page).not.toContain("I didn’t have to know everything");
    expect(page).toContain('<FamilyQuotes skip={["Lynn Benson"]} />');
  });

  it("shows the week block", () => {
    expect(page).toContain("<WeekAtAGlance");
  });
});

it("/books shows the week block, with the Sprouts footnote", () => {
  expect(books).toContain('<WeekAtAGlance footnote="Pages shown are from Sprouts (K-2)."');
});

it("FamilyQuotes skip really drops the named quote and still fills the grid", async () => {
  const { FAMILY_QUOTES } = await import("../../web/lib/familyQuotes");
  const kept = FAMILY_QUOTES.filter((q) => !["Lynn Benson"].some((s) => q.who.startsWith(s))).slice(0, 4);
  expect(kept).toHaveLength(4);
  expect(kept.some((q) => q.who.startsWith("Lynn"))).toBe(false);
  expect(read("web/components/FamilyQuotes.astro")).toContain("FAMILY_QUOTES.filter((q) => !skip.some((s) => q.who.startsWith(s))).slice(0, limit)");
});
