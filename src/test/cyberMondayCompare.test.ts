import { describe, expect, it } from "vitest";
import { CYBER_MONDAY_DEAL, cyberMondayDealLive } from "../../web/lib/cyberMondayDeal";
import { COMPARE_COLUMNS, COMPARE_ROWS } from "../../web/lib/compareOptions";
import { OY_HUNDRED_LESS } from "../../web/lib/onlineYearCopy";

describe("Cyber Monday deal banner (EDEN15, Camila 2026-11-28)", () => {
  it("ends at the Stripe promotion code's expires_at, Tue Dec 15 11:59:59 PM Central", () => {
    expect(CYBER_MONDAY_DEAL.endsAtMs).toBe(1797400799000);
    expect(new Date(CYBER_MONDAY_DEAL.endsAtMs).toISOString()).toBe("2026-12-16T05:59:59.000Z");
    expect(cyberMondayDealLive(CYBER_MONDAY_DEAL.endsAtMs)).toBe(true);
    expect(cyberMondayDealLive(CYBER_MONDAY_DEAL.endsAtMs + 1)).toBe(false);
  });

  it("says Cyber Monday, never Black Friday, and names the code", () => {
    expect(CYBER_MONDAY_DEAL.banner).toBe("Cyber Monday deal: 15% off everything with code EDEN15, through December 15.");
    expect(CYBER_MONDAY_DEAL.banner).not.toMatch(/black friday/i);
  });
});

describe("Compare all four (/homeschool)", () => {
  it("has the four options in order and nine rows of four cells", () => {
    expect([...COMPARE_COLUMNS]).toEqual(["Free Week", "Starter Unit", "Online Year", "Printed Curriculum"]);
    expect(COMPARE_ROWS).toHaveLength(9);
    for (const r of COMPARE_ROWS) expect(r.cells).toHaveLength(4);
  });

  it("matches the live prices and the $100 line", () => {
    const price = COMPARE_ROWS.find((r) => r.label === "Price")!.cells;
    expect(price).toEqual(["$0", "$39", "$149", "$249"]);
    expect(COMPARE_ROWS.find((r) => r.label === "Shipping")!.cells).toEqual(["None", "None", "None", "$12"]);
    expect(COMPARE_ROWS.find((r) => r.label === "Available in")!.cells).toEqual(["Worldwide", "Worldwide", "US, Canada and Australia only", "US only"]);
    expect(OY_HUNDRED_LESS).toBe("That's $100 less than the printed year.");
    expect(249 - 149).toBe(100);
    const perWeek = COMPARE_ROWS.find((r) => r.label === "Cost per week")!.cells;
    expect(perWeek).toEqual(["$0", "$4.33", "$4.14", "$6.92"]);
    for (const c of COMPARE_ROWS.find((r) => r.label === "Each extra child")!.cells) expect(c).toMatch(/^\$\d+(\.\d\d)?: /);
    // Consistency: every option answers every row, and the digital ones all start "Today".
    for (const r of COMPARE_ROWS) for (const c of r.cells) expect(c.trim().length).toBeGreaterThan(0);
    expect(COMPARE_ROWS.find((r) => r.label === "When you can start")!.cells.slice(0, 3)).toEqual(["Today", "Today", "Today"]);
    expect(COMPARE_ROWS.find((r) => r.label === "Length")!.cells).toEqual(["1 week, 5 lessons", "9 weeks, 45 lessons", "36 weeks, 180 lessons", "36 weeks, 180 lessons"]);
    expect([39 / 9, 149 / 36, 249 / 36].map((n) => n.toFixed(2))).toEqual(["4.33", "4.14", "6.92"]);
  });

  it("has no em or en dashes", () => {
    const all = JSON.stringify({ COMPARE_ROWS, COMPARE_COLUMNS, b: CYBER_MONDAY_DEAL.banner, OY_HUNDRED_LESS });
    expect(all).not.toMatch(/[–—]/);
  });
});
