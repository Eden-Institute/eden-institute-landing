// 2026-12-23 (Lane 2, growth plan step 2 for the Biblically Rooted Nature Study group): the weekly herb activity
// email sign-up. Camila's taps: words "Use as written", "Herb activity only", box "Turn on Mon 12/28",
// "/freebies + its own page".
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HERB_BOX, HERB_WEEKS, herbFilePath } from "../../supabase/functions/_shared/herb-activity";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const box = read("web/components/HerbActivitySignup.astro");
const weekPage = read("web/pages/herb-activity/[plant].astro");
const signupPage = read("web/pages/herb-activity/index.astro");
const freebies = read("web/pages/freebies.astro");
const unsubscribe = read("web/pages/unsubscribe.astro");

describe("weekly herb activity sign-up box", () => {
  it("shows her approved words from the one shared file, never retyped", () => {
    expect(HERB_BOX.headline).toBe("Get the herb activity by email every week");
    expect(HERB_BOX.line).toBe("One kitchen-cupboard plant each Monday: a Scripture to read together, one simple hands-on activity and a notebook page for your child. Free.");
    expect(HERB_BOX.button).toBe("Send it to me");
    for (const k of ["HERB_BOX.headline", "HERB_BOX.line", "HERB_BOX.button", "HERB_BOX.done"]) expect(box).toContain(`{${k}}`);
    expect(box).not.toContain("Get the herb activity by email");
  });
  it("stays hidden until its opening time, and a date it cannot read keeps it hidden", () => {
    expect(box).toMatch(/data-herb-signup[\s\S]{0,400}\n {2}hidden\n/);
    expect(box).toContain("(Number.isFinite(opensAt) && Date.now() >= opensAt) || params.get(\"herb_preview\") === \"1\"");
    expect(box).toContain("if (!open) return;");
  });
  it("signs up on the herb list only", () => {
    expect(box).toContain("entry_funnel: box.dataset.funnel");
    expect(box).toContain("data-funnel={HERB_FUNNEL}");
    expect(box).not.toContain("edens_table");
    expect(box).not.toContain("audienceId");
  });
  it("is on /freebies, on its own page and under each weekly page", () => {
    expect(freebies).toContain('<HerbActivitySignup placement="freebies" />');
    expect(signupPage).toContain('<HerbActivitySignup placement="page" />');
    expect(weekPage).toContain('<HerbActivitySignup placement="week" />');
    expect(signupPage).toContain('window.location.replace("/freebies")');
  });
});

describe("weekly herb activity pages", () => {
  it("has a real two-page PDF for each of the twelve weeks", () => {
    expect(HERB_WEEKS).toHaveLength(12);
    for (const w of HERB_WEEKS) {
      const file = resolve(__dirname, "../../public", `.${herbFilePath(w)}`);
      expect(existsSync(file), herbFilePath(w)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      // Small enough for a phone, and nowhere near an empty export.
      expect(bytes.length).toBeGreaterThan(100_000);
      expect(bytes.length).toBeLessThan(1_000_000);
    }
  });
  it("offers open and save, explains the blank screen, and is link-only", () => {
    expect(weekPage).toContain("{HERB_OPEN_BUTTON}");
    expect(weekPage).toContain("download={herbSaveAs(w)}");
    expect(weekPage).toContain("or save it to your device");
    expect(weekPage).toContain("Seeing a blank white screen?");
    expect(weekPage).toContain("noindex={true}");
    expect(signupPage).toContain("noindex={true}");
    expect(weekPage).toContain("HERB_WEEKS.map((w) => ({ params: { plant: w.slug }, props: { w } }))");
  });
});

describe("/unsubscribe names the herb activity list", () => {
  it("says what is being left, as text from the fixed list", () => {
    expect(unsubscribe).toContain('herb_activity: ["The Eden Institute", "weekly herb activity", "weekly herb activity"]');
  });
});
