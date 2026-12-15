/**
 * 2026-12-14, Lane 4 ticket: the Idaho line on /esa, and notebook wording no program can read as "for more than one child".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ESA_OTHER, ESA_PENDING, ESA_STATES, esaCopyProblems } from "../../web/lib/esaStates";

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

describe("2026-12-14 corrections (Camila, \"Yes, all three\")", () => {
  it("Louisiana offers only what can be ordered: the two Starter Units, no notebook, no set", () => {
    const la = ESA_STATES.find((s) => s.slug === "louisiana")!;
    expect(la.items.length).toBe(2);
    for (const i of la.items) expect(i.name).toMatch(/Starter Unit/);
    const text = JSON.stringify(la);
    expect(text).not.toMatch(/Extra Student Notebook/);
    expect(la.statusLabel).toBe("Approved \u00b7 Starter Units orderable now");
    expect(la.summary).toContain("notebooks cannot be ordered there yet");
  });

  it("2026-12-15: Louisiana no longer promises the printed sets (Odyssey: not eligible)", () => {
    const la = ESA_STATES.find((s) => s.slug === "louisiana")!;
    const text = JSON.stringify(la);
    expect(la.summary).toContain("printed curriculum sets are not offered in the LA GATOR marketplace");
    expect(text).not.toMatch(/write back the day they open/);
    expect(text).not.toMatch(/printed sets and notebooks cannot be ordered/);
  });

  it("West Virginia: the call happened, and nothing says approved", () => {
    const wv = ESA_PENDING.find((p) => p.state === "West Virginia")!;
    expect(wv.note).toContain("Onboarding call held December 10, 2026. Not open for orders yet.");
    expect(wv.note).not.toMatch(/approved|rescheduled/i);
  });

  it("the Learn article agrees with the Louisiana page", () => {
    const md = readFileSync("web/content/learn/esa-science-curriculum.md", "utf8");
    const line = md.split("\n").find((l) => l.startsWith("- **Louisiana**"))!;
    expect(line).not.toMatch(/Extra Student Notebooks are/);
    expect(line).toContain("notebooks can't be ordered there yet");
  });
});
