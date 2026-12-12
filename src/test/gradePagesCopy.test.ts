// The six /homeschool/<grade> pages (2026-12-12, Lane SEO, Camila's go): the titles say what families type, and each
// page has a paragraph of its own whose plants really belong to that grade's year (web/lib/scopeAndSequence.ts).
import { describe, expect, it } from "vitest";
import { GRADE_PAGES } from "../../web/lib/gradePages";
import { SEEDLINGS_UNITS, SEEDLINGS_WEEKS, SPROUTS_UNITS, SPROUTS_WEEKS } from "../../web/lib/scopeAndSequence";

const short = (p: string) => p.replace(/\s*\(.*\)$/, "").toLowerCase();

describe("grade pages", () => {
  it("every title says Homeschool Science Curriculum and every heading says online or printed", () => {
    expect(GRADE_PAGES).toHaveLength(6);
    for (const g of GRADE_PAGES) {
      expect(g.title).toMatch(/^Christian (Kindergarten|[1-5](st|nd|rd|th) Grade) Homeschool Science Curriculum$/);
      expect(g.h1).toContain("homeschool science curriculum, online or printed");
      expect(g.description.length, g.slug).toBeLessThanOrEqual(160);
      expect(g.weekHeading).toBe(`What ${g.inSentence} science looks like here`);
      expect(`${g.title}${g.h1}${g.description}${g.weekCopy}`).not.toContain("\u2014");
    }
    expect(new Set(GRADE_PAGES.map((g) => g.weekCopy)).size).toBe(6);
  });

  it("names only plants and units from that grade's own year (third grade: either year)", () => {
    const year = { sprouts: SPROUTS_WEEKS.map((w) => short(w.plant)), seedlings: SEEDLINGS_WEEKS.map((w) => short(w.plant)) };
    const all = [...new Set([...year.sprouts, ...year.seedlings])];
    for (const g of GRADE_PAGES) {
      const text = g.weekCopy.toLowerCase();
      const allowed = g.slug === "third-grade" ? all : year[g.band];
      const named = all.filter((p) => new RegExp(`\\b${p}\\b`).test(text));
      expect(named.length, g.slug).toBeGreaterThanOrEqual(3);
      for (const p of named) expect(allowed, `${g.slug}: ${p}`).toContain(p);
    }
    const text = (slug: string) => GRADE_PAGES.find((g) => g.slug === slug)!.weekCopy;
    expect(text("kindergarten")).toContain(SPROUTS_UNITS[0]);
    expect(text("first-grade")).toContain(SPROUTS_UNITS[1]);
    expect(text("third-grade")).toContain(SEEDLINGS_UNITS[0]);
    expect(text("fourth-grade")).toContain(SEEDLINGS_UNITS[1]);
  });
});
