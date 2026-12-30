// Camila, 2026-12-30: the Pattern Quiz and Wired quiz buttons belong on every page where they fit. A page dropped from
// here by a rewrite would lose its button without anyone noticing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOOTER_LINKS, FOOTER_WIRED } from "@/lib/navLinks";

const page = (p: string) => readFileSync(`${process.cwd()}/web/${p}`, "utf8");
const WIRED = ["pages/index", "pages/homeschool", "pages/homeschool/[grade]", "pages/homeschool/scope-and-sequence", "pages/unschooled-by-design",
  "pages/learn/index", "pages/learn/[slug]", "pages/meet-camila", "pages/as-heard-on", "pages/podcasts", "pages/podcast", "components/PodcastWelcome",
  "pages/why-eden", "pages/resources", "pages/curriculum-finder", "pages/curriculum-finder/[slug]", "pages/groups", "pages/esa/index", "pages/esa/florida", "pages/esa/[state]",
  "pages/freebies", "pages/freebies/sprouts-week-1", "pages/freebies/seedlings-week-1", "pages/results/[slug]"];
const PATTERN_CARD = ["pages/index", "pages/learn/index", "pages/learn/[slug]", "pages/meet-camila", "pages/as-heard-on", "pages/podcasts",
  "pages/podcast", "pages/resources", "pages/freebies"];
const PATTERN_LINK = ["components/PodcastWelcome", "pages/why-eden", "pages/family-health", "pages/free-resources", "pages/back-to-eden",
  "pages/constitutional-herbalism", "pages/herbs/index", "pages/herbs/[slug]"];

describe("quiz buttons on the pages where they fit", () => {
  it.each(WIRED)("%s carries the Wired card", (p) => expect(page(`${p}.astro`)).toContain("<WiredCta placement="));
  it.each(PATTERN_CARD)("%s carries the Pattern Quiz card", (p) => expect(page(`${p}.astro`)).toContain("<PatternQuizCta placement="));
  it.each(PATTERN_LINK)("%s keeps its own Pattern Quiz button", (p) => expect(page(`${p}.astro`)).toMatch(/"\/assessment"/));
  it("both quizzes are in the shared footer and the homepage footer", () => {
    expect(FOOTER_LINKS).toContain(FOOTER_WIRED);
    expect(FOOTER_LINKS.map((l) => l.href)).toContain("/assessment");
    expect(page("pages/index.astro")).toContain("href={FOOTER_WIRED.href}");
  });
});
