// edeninstitute.health/podcast (lane ROI review 2026-12-06, L2 build item 3). Camila's taps:
// URL /podcast, code PODCAST10 (10% off once, coupon JIuscQYn). Pins:
//   - noindex, its own canonical, the code shown once, in the approved spelling
//   - prices come from the checkout constants, never typed
//   - the code line names only the checkouts that take a typed code (the Online Year and Wired
//     carts set no allow_promotion_codes); if that changes, this test makes the page change too
//   - free Week 1 first, Back to Eden Chapter 1 second
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const page = read("web/pages/podcast.astro");
const template = page.slice(page.indexOf("---", 3) + 3);

describe("/podcast", () => {
  it("is for listeners: noindex, its own canonical", () => {
    expect(template).toContain("noindex={true}");
    expect(template).toContain('canonical="https://edeninstitute.health/podcast"');
  });

  it("shows the one approved code, once", () => {
    expect(page).toContain('const PODCAST_CODE = "PODCAST10";');
    expect(template.match(/\{PODCAST_CODE\}/g)?.length).toBe(1);
    expect(template).not.toMatch(/[A-Z]{4,}\d{2}/);
  });

  it("reads prices from the checkout constants", () => {
    expect(page).toContain("dollars(STARTER_PRICE_CENTS)");
    expect(page).toContain("dollars(ONLINE_YEAR_PRICE_CENTS.first_child)");
    expect(template).not.toMatch(/\$\d/);
  });

  it("names only checkouts that take a typed code", () => {
    expect(template).toContain("10% off the Starter Unit, the printed sets and Back to Eden.");
    for (const f of ["supabase/functions/_shared/online-year-checkout.ts", "supabase/functions/_shared/wired-checkout.ts"]) {
      expect(read(f), f).not.toContain("allow_promotion_codes");
    }
    expect(read("supabase/functions/create-checkout/index.ts")).toContain("const NO_PROMO_LOOKUP_KEYS = new Set<string>([])");
  });

  it("puts the free Week 1 first and Chapter 1 second, with no em dashes", () => {
    expect(template.indexOf("{week1}")).toBeLessThan(template.indexOf("{ch1}"));
    expect(template).not.toContain("—");
  });
});
