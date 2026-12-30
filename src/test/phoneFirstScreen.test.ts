// Phone walk-through fixes (Camila's tap "All five", 2026-12-22).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { firstEmailSubject, friendly } from "../../supabase/functions/_shared/weekly-trends-report";

const read = (f: string) => readFileSync(f, "utf8");

describe("first phone screen", () => {
  it("homeschool: what it is comes before the buttons, and the inside link lands on a real section", () => {
    const h = read("web/pages/homeschool.astro");
    expect(h.indexOf("data-phone-what-it-is")).toBeGreaterThan(0);
    expect(h.indexOf("data-phone-what-it-is")).toBeLessThan(h.indexOf('data-cta="homeschool-hero-starter"'));
    expect(h).toContain('href="#showcase-story"');
    expect(read("web/components/ComponentShowcases.astro")).toMatch(/id: "story"/);
  });
  it("home: the promise, then the guide button, then the three doors, all before any proof (2026-12-29)", () => {
    const i = read("web/pages/index.astro");
    const order = ["Take back your family's health and education", 'data-cta="home-hero-where-to-start"', 'data-cta="home-hero-curriculum"', 'id="doors"', "data-quick-links", "<AsHeardOnStrip", "<HostClipReel ids"].map((x) => i.indexOf(x));
    expect(order.every((n) => n > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it("every live Eden's Table sign-up has its own name and first email", () => {
    for (const s of ["sprouts_magnet", "seedlings_magnet", "back_to_eden_ch1", "cultivators_waitlist", "mothers_club", "curriculum_finder", "advent_2026", "reserve", "waitlist"]) {
      expect(friendly("edens_table", s)).not.toContain("General");
      expect(firstEmailSubject(s)).not.toContain("see the email log");
    }
    // The subjects shown in the digest are the ones really sent.
    const sent = read("supabase/functions/_shared/welcome-email-templates.ts");
    for (const s of ["sprouts_magnet", "seedlings_magnet", "back_to_eden_ch1", "unschooled_intro"]) expect(sent).toContain(`subject: '${firstEmailSubject(s)}'`);
    expect(read("supabase/functions/notify-founder-digest/index.ts")).not.toContain("General Waitlist");
  });
});
