// The top menu stays pinned while visitors scroll (founder tap 2026-12-17, "Yes, build it").
// Until then both headers said `sticky top-0` but never stuck: src/index.css put
// overflow-x: hidden on html and body, which turns them into scroll containers.
// Pins (the first fails on the code before this change):
//   - html and body keep the sideways guard, but end on overflow-x: clip (hidden alone breaks sticky)
//   - no other overflow rule on html or body anywhere in our CSS
//   - both headers are sticky top-0
//   - both phone menus are capped at the screen height and scroll inside (a pinned header taller
//     than the screen would put its last links, the buy buttons, out of reach)
//   - the paid guide's save bar is not also pinned at top 0 (it would sit on top of the header)
//   - #957 review: in-page jumps get a site-wide offset (scroll-padding-top), and the tall /books buy
//     boxes are not pinned (pinned, their Order button sat below the fold on laptops)

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8").replace(/\r\n/g, "\n");

/** The declarations of the first `selector { ... }` block in css (no nesting in these rules). */
function block(css: string, selector: string): string {
  const m = css.match(new RegExp(`(^|\\n)\\s*${selector}\\s*\\{([^}]*)\\}`));
  expect(m, `${selector} rule in src/index.css`).not.toBeNull();
  return m![2].replace(/\/\*[\s\S]*?\*\//g, "");
}

/** An .astro file's markup: frontmatter and HTML comments removed. */
function markupOf(src: string): string {
  const body = src.startsWith("---") ? src.slice(src.indexOf("\n---", 3) + 4) : src;
  return body.replace(/<!--[\s\S]*?-->/g, "");
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" ? [] : cssFiles(p);
    return name.endsWith(".css") ? [p] : [];
  });
}

describe("pinned top menu", () => {
  it("html and body guard sideways overflow with clip, not hidden alone", () => {
    const css = read("src", "index.css");
    for (const sel of ["html", "body"]) {
      const decls = [...block(css, sel).matchAll(/overflow(-x|-y)?\s*:\s*([a-z]+)/g)].map((m) => `${m[1] ?? ""}:${m[2]}`);
      // The last overflow-x wins in every browser that knows clip; hidden may stay before it as the fallback.
      expect(decls.at(-1), `${sel}: last overflow declaration`).toBe("-x:clip");
      expect(decls.filter((d) => d.startsWith("-y") || d.startsWith(":")), `${sel}: no overflow-y / overflow`).toEqual([]);
    }
  });

  it("no later html/body rule in index.css (a media query, say) sets overflow again", () => {
    const css = read("src", "index.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const blocks = [...css.matchAll(/(^|[\s,}])(html|body)\s*\{([^}]*)\}/g)];
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    const withOverflow = blocks.filter((b) => /overflow(-x|-y)?\s*:/.test(b[3]));
    expect(withOverflow.length, "only the base html + body rules set overflow").toBe(2);
  });

  it("in-page jumps stop below the pinned header at every width", () => {
    const css = read("src", "index.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(block(css, "html")).toMatch(/scroll-padding-top:\s*6rem/);
    expect(css).toMatch(/@media \(min-width: 1024px\)\s*\{\s*html\s*\{\s*scroll-padding-top:\s*8rem;?\s*\}/);
  });

  // #957 review: these boxes are taller than a laptop screen; pinned, "Order the set" sat below the fold.
  it("the /books buy boxes scroll with the page (not pinned)", () => {
    const books = markupOf(read("web", "pages", "books.astro"));
    for (const id of ["buy", "buy-seedlings", "buy-both"]) {
      const cls = books.match(new RegExp(`<div id="${id}"(?: class="([^"]*)")?`));
      expect(cls, id).not.toBeNull();
      expect(cls![1] ?? "", id).not.toMatch(/\bsticky\b/);
    }
  });

  it("no other stylesheet sets overflow on html or body", () => {
    const offenders = [...cssFiles(join(ROOT, "src")), ...cssFiles(join(ROOT, "web"))]
      .filter((p) => !p.endsWith(join("src", "index.css")))
      .filter((p) => /(^|[\s,}])(html|body)\s*\{[^}]*overflow/.test(readFileSync(p, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("both headers are sticky top-0, and both phone menus fit the screen and scroll", () => {
    const astro = read("web", "components", "Navbar.astro");
    const spa = read("src", "components", "landing", "Navbar.tsx");
    expect(astro).toMatch(/<header class="[^"]*\bsticky top-0\b/);
    expect(spa).toMatch(/<header className="[^"]*\bsticky top-0\b/);
    const astroMenu = astro.match(/<div id="eden-nav-mobile" class="([^"]*)"/)?.[1] ?? "";
    const spaMenu = spa.match(/<div className="(min-\[1024px\]:hidden[^"]*flex-col[^"]*)"/)?.[1] ?? "";
    for (const cls of [astroMenu, spaMenu]) {
      expect(cls).toContain("max-h-[calc(100dvh-6rem)]");
      expect(cls).toContain("overflow-y-auto");
    }
  });

  it("the paid guide's save bar is not pinned on top of the header", () => {
    const guide = read("src", "components", "guide", "GuideTemplate.tsx");
    const bar = guide.match(/<header className="(no-print[^"]*)"/)?.[1];
    expect(bar).toBeDefined();
    expect(bar).not.toMatch(/\bsticky\b/);
  });
});
