// K-5 comparison guide <-> the six grade pages, and the grade pages in llms.txt (2026-12-16, Camila's tap in the
// SEO chat, "Yes, L2 builds it"). llms.txt lines must carry each page's own title + description, verbatim.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GRADE_PAGES, gradePath } from "../../web/lib/gradePages";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const article = read("web/content/learn/best-christian-homeschool-science-curriculum-k-5.md");
const template = read("web/pages/homeschool/[grade].astro");
const llms = read("public/llms.txt");

describe("curriculum internal links", () => {
  it("the K-5 guide links all six grade pages", () => {
    expect(GRADE_PAGES).toHaveLength(6);
    for (const g of GRADE_PAGES) expect(article).toContain(`](${gradePath(g)})`);
    expect(article).toContain("Looking for one grade? See Eden's Table for [kindergarten]");
  });

  it("every grade page links the K-5 guide", () => {
    expect(template).toMatch(/Comparing Christian science programs for K-5\? Read our <a href="\/learn\/best-christian-homeschool-science-curriculum-k-5"[^>]*>side-by-side guide<\/a>\./);
  });

  it("llms.txt lists each grade page with its own title and description, under Programs", () => {
    const programs = llms.slice(llms.indexOf("## Programs"), llms.indexOf("\n## ", llms.indexOf("## Programs") + 3));
    for (const g of GRADE_PAGES) {
      expect(programs).toContain(`- [${g.title}](https://edeninstitute.health${gradePath(g)}): ${g.description}`);
    }
  });

  it("no em dashes in the new words", () => {
    expect(llms).not.toContain("—");
    expect(article.slice(article.indexOf("Looking for one grade?"), article.indexOf("Looking for one grade?") + 400)).not.toContain("—");
  });
});
