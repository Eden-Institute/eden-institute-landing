// edeninstitute.health/podcast (lane ROI review 2026-12-06, L2 build item 3). Camila's taps:
// URL /podcast, code PODCAST10 (10% off once, coupon JIuscQYn). Pins:
//   - noindex, its own canonical, the code shown once, in the approved spelling
//   - prices come from the checkout constants, never typed
//   - the code line names exactly the checkouts whose SESSION BUILDERS take a typed code (Starter,
//     Online Year, printed sets, Back to Eden; not Wired). 12/7: the first version checked the pure
//     _shared pricing files, which never build a session, and wrongly left the Online Year out.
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

  it("names exactly the checkouts whose session builders take a typed code", () => {
    expect(template).toContain("10% off the Starter Unit, the Online Year, the printed sets and Back to Eden.");
    const cc = read("supabase/functions/create-checkout/index.ts");
    expect(cc).toContain("const NO_PROMO_LOOKUP_KEYS = new Set<string>([])");
    expect(cc).toContain("allow_promotion_codes: !NO_PROMO_LOOKUP_KEYS.has(lookup_key)");
    expect(cc.match(/if \(!promoApplied\) sessionParams\.allow_promotion_codes = true/g)?.length).toBeGreaterThanOrEqual(2);
    expect(read("supabase/functions/create-checkout/online-year-checkout.ts")).toContain("params.allow_promotion_codes = true");
    expect(read("supabase/functions/create-checkout/wired-checkout.ts")).not.toContain("allow_promotion_codes");
    // The Wired card (2026-12-30) has its own words; the page around it, code line included, still never names Wired.
    expect(template.replace(/<WiredCta [^>]*\/>/, "")).not.toContain("Wired");
  });

  it("links the affiliate apply page last, with no UTM (internal link)", () => {
    expect(template).toContain('<a href="/affiliates" data-cta="podcast-page-affiliates"');
    expect(template.indexOf("/affiliates")).toBeGreaterThan(template.indexOf("/as-heard-on"));
    expect(template).not.toMatch(/\/affiliates\?utm_/);
  });

  it("puts the free Week 1 first and Chapter 1 second, with no em dashes", () => {
    expect(template.indexOf("{week1}")).toBeLessThan(template.indexOf("{ch1}"));
    expect(template).not.toContain("—");
  });
});
