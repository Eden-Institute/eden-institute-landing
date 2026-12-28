// The Astro header and footer render every entry of src/lib/navLinks.ts, in
// order. The SPA half is navLinks.test.tsx.

import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import { FOOTER_LINKS, NAV_BUTTONS, NAV_LINKS, NAV_PODCAST, type SiteLink } from "@/lib/navLinks";

type RenderableComponent = Parameters<AstroContainer["renderToString"]>[0];
// Imported through a glob, as privatePagesNoTags.astro.test.ts does, because the
// app tsconfig has no type declarations for .astro modules.
const components = import.meta.glob<{ default: RenderableComponent }>(
  ["../../web/components/Navbar.astro", "../../web/components/Footer.astro"],
  { eager: true },
);
const Navbar = components["../../web/components/Navbar.astro"].default;
const Footer = components["../../web/components/Footer.astro"].default;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;");

function hrefsInOrder(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

function expectInOrder(html: string, links: readonly SiteLink[]) {
  const hrefs = hrefsInOrder(html);
  let from = 0;
  for (const link of links) {
    const i = hrefs.indexOf(link.href, from);
    expect(i, `${link.href} at or after position ${from}`).toBeGreaterThanOrEqual(0);
    from = i + 1;
    expect(html).toContain(`>${escapeHtml(link.label)}</a>`);
  }
}

describe("Astro header and footer render the shared list", () => {
  let container: AstroContainer;
  beforeAll(async () => {
    container = await AstroContainer.create();
  });

  it("Navbar.astro renders every link, all three buttons and the podcast link, desktop and mobile", async () => {
    const html = await container.renderToString(Navbar);
    const [desktop, mobile] = html.split('id="eden-nav-mobile"');
    expect(mobile).toBeTruthy();
    // Wide screens: row one carries the buttons, row two the links then the podcast.
    expectInOrder(desktop, [...NAV_BUTTONS, ...NAV_LINKS, NAV_PODCAST]);
    // Mobile menu: the links, the podcast, then the buttons.
    expectInOrder(mobile, [...NAV_LINKS, NAV_PODCAST, ...NAV_BUTTONS]);
    expect(html).toContain('data-cta="nav-take-quiz"');
    expect(html).toContain('data-cta="nav-podcast"');
    // The curriculum shop button opens the four-option chart, on wide screens and in the mobile menu.
    expect(desktop).toContain('href="/homeschool#choose-band" data-cta="nav-shop-curriculum"');
    expect(mobile).toContain('href="/homeschool#choose-band" data-cta="nav-shop-curriculum"');
  });

  it("Footer.astro renders every footer link", async () => {
    const html = await container.renderToString(Footer);
    expectInOrder(html, FOOTER_LINKS);
    expect(html).toContain('data-cta="footer-esa"');
    // 12/23: the free group, number link, new tab; no other footer link opens a new tab from this list.
    expect(html).toMatch(/<a href="https:\/\/www\.facebook\.com\/groups\/1829109941797061" data-cta="footer-nature-study-group" target="_blank" rel="noopener noreferrer"[^>]*>Join the free nature study group<\/a>/);
    expect(html).not.toMatch(/href="\/contact"[^>]*target=/);
  });

  it("/freebies and the home page's own footer carry the same group link (source check)", async () => {
    const { readFileSync } = await import("node:fs");
    for (const [file, cta] of [["web/pages/freebies.astro", "freebies-nature-study-group"], ["web/pages/index.astro", "home-footer-nature-study-group"]] as const) {
      const s = readFileSync(file, "utf8");
      expect(s, file).toMatch(new RegExp(`<a href=\\{NATURE_STUDY_GROUP_URL\\} data-cta="${cta}" target="_blank" rel="noopener noreferrer"[^>]*>\\{NATURE_STUDY_GROUP_LABEL\\}</a>`));
      expect(s, file).not.toMatch(/facebook\.com\/groups\/(?!1829109941797061)/);
    }
  });
});
