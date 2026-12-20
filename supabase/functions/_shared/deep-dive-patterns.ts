// supabase/functions/_shared/deep-dive-patterns.ts
//
// The eight Body Pattern slugs and their names, for the Deep-Dive Guide's email
// path: the static page /go/deep-dive/<slug> (web/pages/go/deep-dive/[slug].astro)
// and the guide-checkout function it posts to. One list, so the page and the
// function can never disagree about which slugs exist. Moved here unchanged from
// guide-checkout/index.ts (2026-12-20).
//
// Pure TypeScript, no Deno globals, so Astro and vitest can import it.

export const DEEP_DIVE_PATTERNS: Readonly<Record<string, string>> = Object.freeze({
  "burning-bowstring": "The Burning Bowstring",
  "open-flame": "The Open Flame",
  "pressure-cooker": "The Pressure Cooker",
  "overflowing-cup": "The Overflowing Cup",
  "drawn-bowstring": "The Drawn Bowstring",
  "spent-candle": "The Spent Candle",
  "frozen-knot": "The Frozen Knot",
  "still-water": "The Still Water",
});

/** The pattern's name ("The Frozen Knot") for a known slug, else null. Case and spaces ignored. */
export function deepDivePatternName(slug: string | null | undefined): string | null {
  const key = (slug ?? "").toLowerCase().trim();
  return Object.prototype.hasOwnProperty.call(DEEP_DIVE_PATTERNS, key) ? DEEP_DIVE_PATTERNS[key] : null;
}

/** The pattern's short name ("Frozen Knot"), the way the quiz emails say it. */
export function deepDiveShortName(name: string): string {
  return name.replace(/^The\s+/, "");
}
