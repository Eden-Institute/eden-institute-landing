// Camila stopped her Substack ("Letters from Eden's Table") on 2026-11-30 and, on
// 2026-12-08 (Lane 2 tap "Remove all 4"), chose to take every link to it off the site:
// the footer and Organization sameAs on every page (src/lib/socials.ts), the static
// sameAs in index.html, the home footer, and the /constitutional-herbalism button
// (now the free Week 1). This fails if a link to HER Substack comes back anywhere.
// Comments that mention the word are fine; an href or URL is not. Other people's
// Substack blogs (e.g. review sources in the curriculum finder) are fine too.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOCIALS } from "../lib/socials";

// Paths are relative to the repo root, where vitest runs.
// src/test is left out on purpose: this file itself names the domain.
const ROOTS = ["web", "web-podcast", "src/components", "src/pages", "src/lib", "src/hooks", "src/contexts",
  "src/integrations", "public", "supabase/functions/_shared"].filter((r) => existsSync(r));
const HER_SUBSTACK = /edeninstituteletters\.substack\.com/i;
const EXT = /\.(astro|tsx?|html|txt|xml|json|md)$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (EXT.test(name) && st.size < 2_000_000) out.push(p);
  }
  return out;
}

describe("no Substack links (stopped 2026-11-30, removed 2026-12-08)", () => {
  it("SOCIALS (footer + Organization sameAs on every page) has no Substack", () => {
    expect(SOCIALS.some((s) => /substack/i.test(s.href) || /substack/i.test(s.label))).toBe(false);
  });

  it("no page, component, library, public file or email template links her Substack", () => {
    const files = ["index.html", ...ROOTS.flatMap((r) => walk(r))];
    expect(files.length).toBeGreaterThan(200); // the walk really read the site
    const hits = files.filter((f) => HER_SUBSTACK.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  }, 30_000);

  it("the /constitutional-herbalism closing button now goes to the free Week 1", () => {
    const page = readFileSync("web/pages/constitutional-herbalism.astro", "utf8");
    const button = page.match(/<a\s[^>]*data-cta="constitutional-freebies"[^>]*>/)?.[0] ?? "";
    expect(button).toContain('href="/freebies"');
  });
});
