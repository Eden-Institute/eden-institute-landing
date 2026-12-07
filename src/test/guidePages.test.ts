// Guide pages (/curriculum-finder/<slug>, punch #470 step 1): the approved words, the quiz gate, the indexing
// guardrail, the em dash rule, and the md-to-finder mapping.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GUIDE_COPY, GUIDE_ENTRIES, GUIDE_NEW_WORDS, buildGuidePage, guideEntryFor, guideName, guidePath, guideRows,
  hasWrittenSections, independentSourceDomains, indexableGuidePaths, isIndexable, modelHrefs, noindexReasons,
  parseGuideMd, priceFact, registrableDomain, resolveSimilar, subheading, visibleStrings, type GuideEntry,
} from "../../web/lib/guide/guidePages";
import { FINDER_COPY, WIRED_IS_PUBLIC, type FinderCurriculum } from "../../web/lib/curriculumFinder";

const template = readFileSync("docs/wired-copy/Wired_Quiz_Resource_Guide_Copy.md", "utf8").replace(/\r\n/g, "\n");
const section3 = template.split("## 3. The page every curriculum gets")[1].split("## 4.")[0];

const row = (o: Partial<FinderCurriculum> = {}): FinderCurriculum => ({
  id: "11111111-1111-4111-8111-111111111111", sheet_id: "C035", name: "Math with Confidence (Kate Snow)", publisher: "Example Press (Kate Snow)",
  link: "https://example-publisher.com/mwc", is_affiliate: false, approach: "Traditional / textbook", approach_secondary: null, subjects: ["Math"],
  grade_min: 0, grade_max: 6, domains_served: ["organizer"], prep_load: "Open-and-go", price_cents: 4295, price_basis: "Per child per year",
  multi_age: true, faith_alignment: "Secular / neutral", eden_band: null, coming_soon: false,
  free_trial_url: "https://example-publisher.com/mwc-samples", free_trial_type: "samples", free_trial_note: "Sample lessons to download.", completely_free: false, free_trial_checked: "2026-11-19",
  mom_pros: ["Short, playful lessons."], mom_cons: ["Needs a parent at the table."],
  mom_sources: [{ title: "Cathy Duffy Reviews: Math with Confidence", url: "https://cathyduffyreviews.com/mwc" }, { title: "Well-Trained Mind forum", url: "https://forums.welltrainedmind.com/topic/1" }],
  mom_note: null, esa_yes_states: ["AZ", "TN", "FL"], last_verified_at: "2026-11-19T00:00:00+00:00", price_covers: "one grade's instructor guide and workbook.",
  screen_based: false, resource_type: "Curriculum", ...o,
});

/** One synthetic finder row per approved md entry, named as the md names it. */
function rowsFromMd(): FinderCurriculum[] {
  const fromMd = GUIDE_ENTRIES.filter((e) => !e.cut).map((e, i) => row({ id: `id-${i}`, sheet_id: e.sheetId, name: e.mdName, publisher: null }));
  // Horizons Math (C038) is a real finder row with no written sections (the template's own example page).
  return [...fromMd, row({ id: "id-c038", sheet_id: "C038", name: "Horizons Math (Alpha Omega Publications)", publisher: "Alpha Omega Publications (AOP)" })];
}
const dashes = /[—–]/;

describe("guide md parse (web/lib/guide/guide-pages.md, a copy of Wired_Quiz_Guide_Pages.md)", () => {
  it("reads every entry: 147 in batches 1-8 + 10 (4 cut: C104 by founder tap 2026-12-01; batch 10 = C038 Horizons, founder tap 2026-11-28), 25 batch 9 family notes mapped to their sheet ids", () => {
    const b18 = GUIDE_ENTRIES.filter((e) => /^C/.test(e.mdId));
    const b9 = GUIDE_ENTRIES.filter((e) => /^c/.test(e.mdId));
    expect(b18).toHaveLength(147);
    expect(b18.filter((e) => e.cut).map((e) => e.mdId).sort()).toEqual(["C071", "C072", "C077", "C104"]);
    expect(b18.filter((e) => !e.cut).every((e) => e.why && e.kids && e.whoElse.length >= 2 && e.similar.length >= 1)).toBe(true);
    expect(b9).toHaveLength(25);
    expect(b9.map((e) => e.sheetId)).toEqual(Array.from({ length: 25 }, (_, i) => `C${153 + i}`));
    expect(b9.filter((e) => !e.familyNote).map((e) => e.mdId)).toEqual(["c22"]); // Rain for Roots: kept without a note
    expect(b9.every((e) => hasWrittenSections(e))).toBe(true);
  });

  it("never carries a note for us onto a page (approval lines, Status lines, the Cut list)", () => {
    for (const e of GUIDE_ENTRIES) {
      for (const s of [e.why, e.kids, e.familyNote, ...e.whoElse, ...e.similar]) {
        if (!s) continue;
        expect(s, e.mdId).not.toMatch(/^\(|APPROVED|Status:|^CUT|claude\.ai|Cut \(6\)/);
      }
    }
  });

  it("the copy in the repo is the source file unchanged below its header", () => {
    const copy = readFileSync("web/lib/guide/guide-pages.md", "utf8").replace(/\r\n/g, "\n");
    expect(copy.startsWith("<!--")).toBe(true);
    const body = copy.replace(/^<!--[\s\S]*?-->\n/, "");
    expect(body.startsWith("# Wired Resource Guide: curriculum page sections\n")).toBe(true);
    expect(parseGuideMd(copy)).toEqual(GUIDE_ENTRIES);
  });
});

describe("template words (copy section 3, approved 2026-11-19)", () => {
  it("every label and fixed line is in the approved template", () => {
    expect(section3).toContain("Search title: [Name]: Pros and Cons, Price, and Who It Fits");
    expect(GUIDE_COPY.title("[Name]")).toBe("[Name]: Pros and Cons, Price, and Who It Fits");
    expect(section3).toContain(`Search snippet: ${GUIDE_COPY.snippet("[Name]", "[x to y]")}`);
    expect(section3).toContain(Object.values(GUIDE_COPY.glance).join(" · "));
    expect(section3).toContain(`When a fact isn't confirmed: ${GUIDE_COPY.notConfirmed} (never a guess)`);
    for (const h of [GUIDE_COPY.atAGlance, GUIDE_COPY.why, GUIDE_COPY.kids, GUIDE_COPY.whoElse, GUIDE_COPY.moms, GUIDE_COPY.costs, GUIDE_COPY.freeToTry, GUIDE_COPY.esa, GUIDE_COPY.whereToBuy, GUIDE_COPY.similar, GUIDE_COPY.howItFits, GUIDE_COPY.sources]) {
      expect(section3, h).toMatch(new RegExp(`^### ${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m"));
    }
    expect(section3).toContain(`then: ${GUIDE_COPY.quizSentence}`);
    expect(GUIDE_COPY.quizSentence).toBe(`${GUIDE_COPY.quizLead} ${GUIDE_COPY.quizLinkText}`);
    expect(section3).toContain(GUIDE_COPY.momsLike);
    expect(section3).toContain(GUIDE_COPY.momsHard);
    expect(section3).toContain(GUIDE_COPY.neverTestimonials);
    expect(section3).toContain("Checked [date] on [publisher site]. Prices change, so check before you buy.");
    expect(section3).toContain(`Free to try\n\nEVERY PAGE: [Label]: [what it is, in one line]. Button: ${GUIDE_COPY.tryFree}`);
    expect(section3).toContain(GUIDE_COPY.esaYes);
    expect(section3).toContain(GUIDE_COPY.esaSeeGuide);
    expect(section3).toContain(`EVERY PAGE: ${GUIDE_COPY.fromPublisher} [link]. ${GUIDE_COPY.otherSellers}`);
    expect(section3).toContain(GUIDE_COPY.howItFitsLine("math book"));
    expect(section3).toContain(`EVERY PAGE: ${GUIDE_COPY.factsFrom("[publisher site]", "[date]")} ${GUIDE_COPY.prosConsFrom("[sources]")} See something out of date? Tell us.`);
    expect(template).toContain(`Small labels when they apply: Open-and-go · ${GUIDE_COPY.freeLabels.samples} (or ${GUIDE_COPY.freeLabels.free_trial}, ${GUIDE_COPY.freeLabels.free_lessons}, ${GUIDE_COPY.freeLabels.placement_test}, ${GUIDE_COPY.freeLabels.fully_free})`);
    expect(template).toContain(`Buttons: ${FINDER_COPY.seeGuide} (opens its page)`);
    expect(template).toContain(GUIDE_COPY.priceSeePublisher);
  });

  it("title, snippet and canonical per page", () => {
    const m = buildGuidePage(row(), [row()], { wiredPublic: false });
    expect(m.name).toBe("Math with Confidence"); // "(Kate Snow)" only repeats the publisher
    expect(m.title).toBe("Math with Confidence: Pros and Cons, Price, and Who It Fits");
    expect(m.description).toBe("An honest look at Math with Confidence for grades K to 6: what moms like, what they find hard, what it costs, and the kids it tends to suit.");
    expect(m.canonical).toBe("https://edeninstitute.health/curriculum-finder/math-with-confidence-kate-snow");
    expect(m.subheading).toBe("Math curriculum for grades K to 6, from Example Press (Kate Snow)");
    expect(guideName({ name: "Signing Time (ASL)", publisher: "Signing Time" })).toBe("Signing Time (ASL)");
    expect(subheading(row({ subjects: ["Math"], resource_type: "App", publisher: "Kahoot DragonBox AS", grade_min: 0, grade_max: 8 }))).toBe("Math app for grades K to 8, from Kahoot DragonBox AS");
    expect(subheading(row({ subjects: ["Language arts"], resource_type: "Other", publisher: "Monument Publishing", grade_min: 6, grade_max: 12 }))).toBe("Language arts for grades 6 to 12, from Monument Publishing");
    expect(subheading(row({ subjects: ["Science"], grade_min: 3, grade_max: 3, publisher: null }))).toBe("Science curriculum for grade 3");
    expect(priceFact(row({ price_cents: 24900, price_basis: "Per family set (one-time)" }))).toBe("$249, per family set (one-time)");
    expect(priceFact(row({ price_cents: 4250, price_basis: null }))).toBe("$42.50");
    expect(priceFact(row({ price_cents: null }))).toBeNull();
    expect(guidePath("Math-U-See")).toBe("/curriculum-finder/math-u-see");
  });
});

describe("the Wired quiz gate (WIRED_IS_PUBLIC)", () => {
  const rows = rowsFromMd();
  const mwc = rows.find((r) => r.sheet_id === "C035") as FinderCurriculum;

  it("dark: no quiz sentence, no How it fits block, no /wired link on any page", () => {
    for (const r of guideRows(rows)) {
      const m = buildGuidePage(r, rows, { wiredPublic: false });
      expect(m.kidsQuiz).toBe(false);
      expect(m.howItFits).toBeNull();
      for (const s of visibleStrings(m)) expect(s, r.sheet_id).not.toMatch(/8-minute quiz|free quiz|wired\?|Learner Blueprint/i);
      for (const h of modelHrefs(m)) expect(h).not.toMatch(/\/wired/);
    }
    const m = buildGuidePage(mwc, rows, { wiredPublic: false });
    expect(m.kids).toBe("Kids who love patterns and order (our Organizers), and kids who think with their hands and want to do it, not just watch (our Makers), especially young kids who enjoy games.");
  });

  it("public: the quiz sentence comes back as a link and How it fits shows", () => {
    const m = buildGuidePage(mwc, rows, { wiredPublic: true });
    expect(m.kidsQuiz).toBe(true);
    expect(m.howItFits).toBe(GUIDE_COPY.howItFitsLine("math book"));
  });

  it("the live switch is still off (flip it only on launch day, with /wired going indexable)", () => {
    expect(WIRED_IS_PUBLIC).toBe(false);
  });

  it("the page source gates every quiz line on WIRED_IS_PUBLIC", () => {
    const src = readFileSync("web/pages/curriculum-finder/[slug].astro", "utf8");
    expect(src).toContain("wiredPublic: WIRED_IS_PUBLIC");
    // The only /wired links sit inside the two gated blocks (kidsQuiz, howItFits).
    const wiredLinks = src.split("\n").filter((l) => l.includes('href="/wired"'));
    expect(wiredLinks).toHaveLength(2);
    expect(wiredLinks[0]).toContain("m.kidsQuiz &&");
    expect(src).toMatch(/\{m\.howItFits && \([\s\S]*?href="\/wired"/);
  });
});

describe("indexing guardrail (copy section 1, approved)", () => {
  const entry = guideEntryFor("C035");
  it("indexable only with a checked price, grades, pros, cons, 2+ independent sources and written sections", () => {
    expect(noindexReasons(row(), entry)).toEqual([]);
    expect(noindexReasons(row({ price_cents: null }), entry)).toEqual(["no checked price"]);
    expect(noindexReasons(row({ completely_free: true, price_cents: null }), entry)).toEqual([]);
    expect(noindexReasons(row({ last_verified_at: null }), entry)).toEqual(["no checked price"]);
    expect(noindexReasons(row({ grade_max: null }), entry)).toEqual(["no grade range"]);
    expect(noindexReasons(row({ mom_pros: [] }), entry)).toEqual(["no pros"]);
    expect(noindexReasons(row({ mom_cons: [] }), entry)).toEqual(["no cons"]);
    expect(noindexReasons(row(), null)).toEqual(["no approved written sections"]);
    expect(noindexReasons(row({ sheet_id: "C038" }), guideEntryFor("C038"))).toEqual([]); // batch 10, approved 2026-11-28
  });

  it("two sources means two different sites, and never the publisher's own", () => {
    const one = [{ title: "a", url: "https://cathyduffyreviews.com/a" }, { title: "b", url: "https://mail.cathyduffyreviews.com/b" }];
    expect(independentSourceDomains(row({ mom_sources: one }))).toEqual(["cathyduffyreviews.com"]);
    expect(noindexReasons(row({ mom_sources: one }), entry)).toEqual(["fewer than 2 independent review sources"]);
    const own = [{ title: "a", url: "https://cathyduffyreviews.com/a" }, { title: "SCM forum", url: "https://simplycharlottemason.com/scmforum/x" }];
    expect(independentSourceDomains(row({ link: "https://simplycharlottemason.com/", mom_sources: own }))).toEqual(["cathyduffyreviews.com"]);
    expect(registrableDomain("https://www.spelfabet.com.au/x")).toBe("spelfabet.com.au");
  });

  it("the sitemap lists indexable pages only, never a coming-soon set", () => {
    const thin = row({ id: "2", sheet_id: "C036", name: "Miquon Math", mom_sources: [] });
    const soon = row({ id: "3", sheet_id: "C033", name: "Eden's Table: grades 6-8", coming_soon: true });
    expect(indexableGuidePaths([row(), thin, soon])).toEqual(["/curriculum-finder/math-with-confidence-kate-snow"]);
    expect(guideRows([row(), thin, soon])).toHaveLength(2);
    expect(isIndexable(thin)).toBe(false);
  });
});

describe("no em dashes, and approved similar picks only", () => {
  it("no em or en dash in any template word, new word, or approved md section", () => {
    const strings = [...Object.values(GUIDE_COPY).filter((v) => typeof v === "string"), ...Object.values(GUIDE_COPY.glance), ...Object.values(GUIDE_COPY.freeLabels), ...Object.values(GUIDE_COPY.faith), ...Object.values(GUIDE_NEW_WORDS), GUIDE_COPY.howItFitsLine("math book"), GUIDE_COPY.title("x"), GUIDE_COPY.snippet("x", "K to 2"), FINDER_COPY.seeGuide] as string[];
    for (const s of strings) expect(s).not.toMatch(dashes);
    const rows = rowsFromMd();
    for (const r of guideRows(rows)) for (const s of visibleStrings(buildGuidePage(r, rows, { wiredPublic: true }))) expect(s, r.sheet_id).not.toMatch(dashes);
  });

  it("every approved similar pick resolves to a finder row and links its guide page; a pick to a missing row drops", () => {
    const rows = rowsFromMd();
    const all = GUIDE_ENTRIES.flatMap((e: GuideEntry) => e.similar);
    expect(all.length).toBeGreaterThan(400);
    const unresolved = all.filter((l) => !resolveSimilar(l, rows));
    expect(unresolved).toEqual([]);
    const p = resolveSimilar("If you'd like an openly Christian option: Horizons Math ($120.00 per subject per year).", rows);
    expect(p?.parts).toEqual([
      { text: "If you'd like an openly Christian option: " },
      { text: "Horizons Math", href: "/curriculum-finder/horizons-math-alpha-omega-publications" },
      { text: " ($120.00 per subject per year)." },
    ]);
    // Without a Horizons row (unapproved), that line drops.
    expect(resolveSimilar("If you'd like an openly Christian option: Horizons Math ($120.00 per subject per year).", rows.filter((r) => r.sheet_id !== "C038"))).toBeNull();
    // Eden's Table lines link each band and already say "Ours".
    const eden = resolveSimilar("If you want plants: Eden's Table (Ours: Sprouts for K to 2, Seedlings for 3 to 5).", rows);
    expect(eden?.parts.filter((x) => x.href).map((x) => x.text)).toEqual(["Sprouts", "Seedlings"]);
    expect(eden?.addOurs).toBe(false);
  });
});

// The real finder rows, when the build keys are present (they are in .env locally; CI without them skips).
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
describe.skipIf(!url || !key)("against the live finder rows", () => {
  it("every approved md entry maps to a finder row, and every similar pick resolves", async () => {
    const res = await fetch(`${url}/rest/v1/rpc/curriculum_finder_list`, { method: "POST", headers: { apikey: key as string, "Content-Type": "application/json" }, body: "{}" });
    const rows = (await res.json()) as FinderCurriculum[];
    expect(rows.length).toBeGreaterThan(100);
    const ids = new Set(guideRows(rows).map((r) => r.sheet_id));
    const unmapped = GUIDE_ENTRIES.filter((e) => !e.cut && !ids.has(e.sheetId)).map((e) => `${e.mdId} ${e.mdName}`);
    expect(unmapped, "approved guide entries with no finder row").toEqual([]);
    const noEntry = guideRows(rows).filter((r) => !guideEntryFor(r.sheet_id)).map((r) => `${r.sheet_id} ${r.name}`);
    // Reported, not failed: these get a facts-only page, noindex.
    console.info(`[guide pages] finder rows with no written sections (facts-only, noindex): ${noEntry.join("; ") || "none"}`);
    const dropped = GUIDE_ENTRIES.flatMap((e) => e.similar.map((l) => [e.mdId, l] as const)).filter(([, l]) => !resolveSimilar(l, rows));
    expect(dropped).toEqual([]);
  }, 30_000);
});

describe("publisher-owned review sites", () => {
  it("a forum on the publisher's own domain never counts, even when the free sample sits elsewhere", () => {
    const r = row({ name: "First Language Lessons (Well-Trained Mind Press)", publisher: "Well-Trained Mind Press", link: "https://www.anrdoezrs.net/click-1?url=https%3A%2F%2Fwww.christianbook.com%2Ffll", is_affiliate: true,
      free_trial_url: "https://s3.us-east-1.amazonaws.com/samples.welltrainedmind.com/FLL1_sample.pdf",
      mom_sources: [{ title: "WTM forum", url: "https://forums.welltrainedmind.com/topic/1" }, { title: "Real Life at Home", url: "https://www.reallifeathome.com/fll/" }] });
    expect(independentSourceDomains(r)).toEqual(["reallifeathome.com"]);
    expect(independentSourceDomains(row({ name: "Mango Languages", publisher: "Mango Languages", mom_sources: [{ title: "a", url: "https://ourjourneywestward.com/x" }, { title: "b", url: "https://cathyduffyreviews.com/y" }] }))).toHaveLength(2);
  });
});
