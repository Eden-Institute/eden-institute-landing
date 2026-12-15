// 2026-12-15 (Camila, review page 12:48: "Keep it, put the printable on /podcasts"). The Jan 4 Tales & Table Talk
// launch email promises the Episode 1 printable on /podcasts#ttt. This keeps the promise from breaking quietly.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const page = readFileSync(resolve(__dirname, "../../web/pages/podcasts.astro"), "utf8");

describe("/podcasts Episode 1 printable", () => {
  it("the PDF ships with the site and is a PDF (header + size; 3 pages checked by hand 12/15)", () => {
    const pdf = readFileSync(resolve(__dirname, "../../public/podcast/ttt-ep01-seven-chairs-and-a-dog-printable.pdf"));
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(50_000);
  });

  it("sits in the Tales & Table Talk card (the email links #ttt) with open and save links", () => {
    expect(page).toContain('file: "/podcast/ttt-ep01-seven-chairs-and-a-dog-printable.pdf"');
    expect(page).toContain("13 question cards");
    expect(page).toMatch(/Open the printable/);
    expect(page).toMatch(/or save it to your device/);
    const ttt = page.indexOf('key: "ttt"');
    const ccp = page.indexOf('key: "ccp"');
    const printable = page.indexOf("printable: {");
    expect(ttt).toBeGreaterThan(-1);
    expect(printable).toBeGreaterThan(ttt);
    expect(printable).toBeLessThan(ccp);
  });

  it("no line that goes out of date on launch day", () => {
    expect(page).not.toContain("Both start in January");
    expect(page).not.toContain("Hear the day they launch");
  });
});
