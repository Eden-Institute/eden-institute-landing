/**
 * 2026-12-09, Lane 2: /esa/missouri (Camila's "Go, build it", 12/9).
 *
 * Odyssey approved 4 of our 6 MOScholars offerings on 12/8 (both printed sets, both Starter Units). Missouri must
 * leave the "newly approved, cannot be ordered yet" list, whose wording went stale the day the listings were approved.
 *
 * 2026-12-09 14:25 (Lane 4 portal read): the two notebooks were approved on re-review, retitled "Student Notebook"
 * for ONE child, after being denied 12/8 as "for more than one child". The page offers all six (its Product JSON-LD
 * is built from `items`) and never words a notebook as extra, second, or for another child or a sibling.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ESA_NEWLY_APPROVED, ESA_STATES, esaCopyProblems } from "../../web/lib/esaStates";

const mo = ESA_STATES.find((s) => s.slug === "missouri");

describe("/esa/missouri", () => {
  it("exists as an open Odyssey marketplace state", () => {
    expect(mo).toBeDefined();
    expect(mo!.status).toBe("open");
    expect(mo!.platform).toBe("Odyssey");
  });

  it("offers exactly the six approved offerings, notebooks at $39.99 for one child", () => {
    expect(mo!.items.map((i) => i.name)).toEqual([
      "Sprouts (grades K-2) Printed Curriculum Set",
      "Sprouts (grades K-2) 9-Week Starter Unit",
      "Sprouts (grades K-2) Student Notebook",
      "Seedlings (grades 3-5) Printed Curriculum Set",
      "Seedlings (grades 3-5) 9-Week Starter Unit",
      "Seedlings (grades 3-5) Student Notebook",
    ]);
    for (const nb of mo!.items.filter((i) => /Notebook/.test(i.name))) {
      expect(nb.priceValue).toBe(39.99);
      expect(nb.note).toMatch(/one child/);
    }
  });

  it("never words a notebook the way Odyssey denied it (extra, second, another child, sibling)", () => {
    // The eligibility answer quotes the Treasurer ("the sibling of a past recipient"): that is not about notebooks.
    const { guide, ...rest } = mo!;
    const text = JSON.stringify(rest) + JSON.stringify(guide.sections.filter((s) => !/^Who can use/.test(s.q)));
    expect(text).not.toMatch(/\bextra\b|\bsecond\b|another child|sibling|more than one child/i);
    expect(text).not.toMatch(/not orderable/);
  });

  it("never promises an instant download (on Odyssey the link is emailed by hand)", () => {
    expect(JSON.stringify(mo)).not.toMatch(/instant|right away|immediately/i);
  });

  it("cites the four MOScholars Odyssey articles by their full addresses", () => {
    const hrefs = mo!.guide.sources.map((x) => x.href);
    for (const id of ["17011400", "17011395", "17011415", "17649584"]) {
      expect(hrefs.some((h) => h.startsWith(`https://support.withodyssey.com/en/articles/${id}-`))).toBe(true);
    }
  });

  it("is no longer in the newly-approved list (its 'cannot be ordered yet' note is stale)", () => {
    expect(ESA_NEWLY_APPROVED.map((p) => p.state)).not.toContain("Missouri");
  });

  it("passes the ESA copy rules (banned words, em dashes) and the 134-160 meta length", () => {
    const strings = JSON.stringify(mo).match(/"(?:[^"\\]|\\.)*"/g)!.map((s) => JSON.parse(s) as string);
    const visible = strings.filter((s) => !s.startsWith("http") && !s.startsWith("/"));
    expect(visible.flatMap((s) => esaCopyProblems(s).map((p) => `${p}: ${s.slice(0, 60)}`))).toEqual([]);
    expect(mo!.metaDescription!.length).toBeGreaterThanOrEqual(134);
    expect(mo!.metaDescription!.length).toBeLessThanOrEqual(160);
  });

  it("the /esa hub does not print an empty 'including , newly approved' when that list is empty", () => {
    const page = readFileSync("web/pages/esa/index.astro", "utf8");
    expect(page).toContain('{newList ? `, including ${newList}, newly approved` : ""}');
    expect(page).not.toMatch(/including \{newList\}, newly approved/);
  });
});
