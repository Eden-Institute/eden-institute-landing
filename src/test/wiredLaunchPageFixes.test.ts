// Three page fixes inside the 1/20 Wired launch PR (NP read 12/22, fixed 12/23). Source-level checks:
// each fails if the old markup comes back.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PLACEMENT_LABEL } from "../../supabase/functions/_shared/wired-funnel";
import { wiredHref } from "../../web/lib/wiredButtons";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("Wired launch page fixes", () => {
  it("header: both navbars tighten the link row below 1160 px, so the podcast button is not cut off at 1024", () => {
    for (const p of ["web/components/Navbar.astro", "src/components/landing/Navbar.tsx"]) {
      const s = read(p);
      expect(s).toContain("gap-3 min-[1160px]:gap-6");
      expect(s.match(/tracking-normal min-\[1160px\]:tracking-wide/g)?.length).toBe(2);
    }
  });

  it("ESA state pages: the quiz card sits above the disclaimer and the footer", () => {
    const s = read("web/pages/esa/[state].astro");
    const card = s.indexOf("<WiredCta");
    expect(card).toBeGreaterThan(0);
    expect(s.lastIndexOf("<WiredCta")).toBe(card);
    expect(card).toBeLessThan(s.indexOf("{ESA_DISCLAIMER}"));
    expect(card).toBeLessThan(s.indexOf("<footer"));
  });

  it("curriculum finder: both quiz links carry a placement and the click attributes", () => {
    const s = read("web/components/islands/CurriculumFinder.tsx");
    expect(s).not.toContain('href="/wired"');
    expect(s.match(/href=\{wiredHref\("finder_inline"\)\} data-cta="wired" data-cta-placement="finder_inline"/g)?.length).toBe(2);
    expect(wiredHref("finder_inline")).toBe("/wired?p=finder_inline");
    expect(PLACEMENT_LABEL.finder_inline).toBe("curriculum finder");
  });
});
