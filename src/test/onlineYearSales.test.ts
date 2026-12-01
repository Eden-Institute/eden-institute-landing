import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ONLINE_YEAR_ON_SALE } from "../../web/lib/onlineYearLaunch";
import { ONLINE_YEAR_PRICE_CENTS } from "../../supabase/functions/_shared/online-year-checkout";
import { OY_APPROVED_CARD, OY_APPROVED_FAQ, OY_SALES_LINES, onlineYearDetails, starterCreditLineOnSale } from "../../web/lib/onlineYearCopy";

describe("Online Year on the website (OY9)", () => {
  it("is on sale (launched 2026-11-28)", () => {
    expect(ONLINE_YEAR_ON_SALE).toBe(true);
  });

  it("uses the approved card, word for word", () => {
    expect(OY_APPROVED_CARD.step).toBe("Step 3 · The whole year, online");
    expect(OY_APPROVED_CARD.price).toBe("$149 a year");
    expect(OY_APPROVED_CARD.points).toHaveLength(6);
    expect(OY_APPROVED_CARD.button).toBe("Start the Online Year");
  });

  it("names the right band in the details (Seedlings uses the same words with its band name and grades)", () => {
    expect(onlineYearDetails("sprouts")[0]).toMatch(/^The Online Year opens all 36 weeks of Sprouts \(K-2\) in your browser/);
    expect(onlineYearDetails("seedlings")[0]).toMatch(/^The Online Year opens all 36 weeks of Seedlings \(3-5\) in your browser/);
    expect(onlineYearDetails("sprouts")).toHaveLength(6);
  });

  it("keeps the ESA question off the page until the Online Year can be ordered through ESA", () => {
    expect(OY_APPROVED_FAQ).toHaveLength(10);
    expect(OY_APPROVED_FAQ.some((f) => /ESA|scholarship/i.test(f.q + f.a))).toBe(false);
    expect(OY_APPROVED_FAQ.find((f) => f.q === "Does my Starter Unit count toward it?")!.a).toContain("your first year is $110");
  });

  it("launch-day Starter credit line and the sales lines", () => {
    expect(starterCreditLineOnSale("Sprouts")).toBe("Comes with a $39 credit toward the Sprouts year, printed or online, whenever you're ready for the rest.");
    expect(OY_SALES_LINES.anchor).toBe("All 36 weeks on screen for $149, against $249 plus $12 shipping for the printed set.");
    expect(JSON.stringify({ OY_APPROVED_CARD, OY_APPROVED_FAQ, OY_SALES_LINES, d: onlineYearDetails("sprouts") })).not.toMatch(/—/);
  });

  // Nov 30 evening, her review page 9tFD2WEoMfJN9pZrvNRN5t (Send 18:44 CT, all 4 "Use this one").
  it("the 4 Nov 30 evening changes, word for word", () => {
    const root = join(__dirname, "..", "..");
    const homeschool = readFileSync(join(root, "web", "pages", "homeschool.astro"), "utf8").replace(/\s+/g, " ");
    const qs = OY_APPROVED_FAQ.map((f) => f.q);
    const time = OY_APPROVED_FAQ.find((f) => f.q === "How much time does it take each day?")!;
    expect(qs.indexOf("How much time does it take each day?")).toBe(qs.indexOf("What do I need?") + 1);
    expect(homeschool).toContain(time.a);
    const sib = OY_APPROVED_FAQ.find((f) => f.q === "How do siblings work?")!.a;
    expect(sib.startsWith("You teach one lesson to all of them, and each child in the same band gets their own license.")).toBe(true);
    expect(sib).toContain("and one more device. Two children come to $178 a year, and three come to $207. You can add a sibling anytime");
    expect(onlineYearDetails("sprouts")[3]).toBe("It's for your family at home. Every page carries your family's name, and the Teacher's Guide and storybook stay on screen. You sign in with a code we email you, on 3 devices with one child, plus one more for each sibling you add.");
    expect(JSON.stringify(OY_APPROVED_FAQ) + onlineYearDetails("seedlings").join(" ")).not.toContain("nothing downloads");
    const sales = readFileSync(join(root, "web", "components", "OnlineYearSales.astro"), "utf8");
    expect(sales).toContain("<FamilyQuotes />");
    expect(sales.indexOf("<FamilyQuotes />")).toBeLessThan(sales.indexOf("OY_APPROVED_DETAILS_HEADING}"));
  });

  it("carries Product + Offer + FAQPage structured data, priced from the checkout's own amount (deep audit 12, 2026-12-01)", () => {
    const root = join(__dirname, "..", "..");
    const sales = readFileSync(join(root, "web", "components", "OnlineYearSales.astro"), "utf8");
    expect(sales).toContain("jsonLd={jsonLd}");
    expect(sales).toContain('"@type": "Product"');
    expect(sales).toContain('"@type": "FAQPage"');
    expect(sales).toContain("ONLINE_YEAR_PRICE_CENTS.first_child / 100");
    expect(sales).toContain("OY_APPROVED_FAQ.map");
    expect(sales).toContain("const jsonLd = noindex ? undefined");
    // The schema price and the price on the page must be the same number.
    expect(OY_APPROVED_CARD.price).toBe(`$${ONLINE_YEAR_PRICE_CENTS.first_child / 100} a year`);
    for (const img of ["ET_WeekAtAGlance.webp", "ET_Seedlings_StarterUnit.webp"]) {
      expect(sales).toContain(`/showcases/${img}`);
      expect(() => readFileSync(join(root, "public", "showcases", img))).not.toThrow();
    }
  });
});
