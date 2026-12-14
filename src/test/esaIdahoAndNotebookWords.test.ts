/**
 * 2026-12-14, Lane 4 ticket: the Idaho line on /esa, and notebook wording no program can read as "for more than one child".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ESA_OTHER, ESA_STATES, esaCopyProblems } from "../../web/lib/esaStates";

describe("/esa Idaho line", () => {
  const idaho = ESA_OTHER.find((p) => p.state === "Idaho");

  it("says what the state's pages say: the window, the years, the four subjects, the receipt", () => {
    expect(idaho?.program).toBe("Parental Choice Tax Credit");
    expect(idaho!.note).toContain("January 15 to March 15, 2027");
    expect(idaho!.note).toContain("expenses paid in 2026");
    for (const subject of ["language arts", "math", "science", "social studies"]) expect(idaho!.note).toContain(subject);
    expect(idaho!.note).toContain("Eden's Table is the science part");
    expect(idaho!.note).toContain("receipt");
    expect(esaCopyProblems(idaho!.note)).toEqual([]);
  });

  it("never claims Idaho approved us, or lists Idaho as a state we are approved in", () => {
    expect(idaho!.note).not.toMatch(/approved|registered|eligible vendor/i);
    expect(ESA_STATES.map((s) => s.state)).not.toContain("Idaho");
  });
});

describe("notebook wording on every state page", () => {
  it("every notebook note is one notebook for one child, never a second one or another child", () => {
    const notebooks = ESA_STATES.flatMap((s) => s.items.filter((i) => /Notebook$/.test(i.name)).map((i) => ({ state: s.state, note: i.note })));
    expect(notebooks.length).toBeGreaterThan(4);
    for (const n of notebooks) {
      expect(n.note, n.state).toMatch(/One write-in notebook for one child\./);
      expect(n.note, n.state).not.toMatch(/second|another child|sibling/i);
    }
  });

  it("the pages a program reviewer reads (/curriculum, /esa/florida, the invoice form) never word it the denied way", () => {
    for (const file of ["web/pages/curriculum.astro", "web/lib/esaFlorida.ts", "web/components/islands/EsaInvoiceForm.tsx", "web/lib/esaStates.ts"]) {
      const text = readFileSync(file, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      expect(text, file).not.toMatch(/second write-in notebook|notebook for another child|brother or sister sharing/i);
    }
  });
});
