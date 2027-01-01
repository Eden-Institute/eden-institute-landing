// W11: the Wired quiz buttons + exit pop-up. Approved copy word for word; while the quiz is dark every card is the tester invitation.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { WIRED_B, WIRED_CARDS, WIRED_IS_PUBLIC, WIRED_POPUP, wiredHref } from "../../web/lib/wiredButtons";
import { WIRED_TESTER_DOOR } from "../../web/lib/wiredDoor";
import { NAV_LINKS } from "../../src/lib/navLinks";
import { STATIC_PATHS } from "../../web/lib/sitemapStaticPaths";
// Imported through a glob, as the other *.astro.test.ts files do (the app tsconfig has no .astro module types).
type RenderableComponent = Parameters<AstroContainer["renderToString"]>[0];
const components = import.meta.glob<{ default: RenderableComponent }>(
  ["../../web/components/WiredCta.astro", "../../web/components/ExitOffer.astro"],
  { eager: true },
);
const WiredCta = components["../../web/components/WiredCta.astro"].default;
const ExitOffer = components["../../web/components/ExitOffer.astro"].default;


const approved = readFileSync(new URL("../../docs/wired-copy/Wired_Quiz_Buttons_and_Popup.md", import.meta.url), "utf8");

describe("Wired buttons: approved copy word for word (Wired_Quiz_Buttons_and_Popup.md, 2026-11-19 5:14 PM CT)", () => {
  it("every card's headline, text and button appear in the approved file", () => {
    for (const [placement, c] of Object.entries(WIRED_CARDS)) {
      if (c.headline) expect(approved, `${placement} headline`).toContain(c.headline);
      expect(approved, `${placement} text`).toContain(c.text);
      expect(approved, `${placement} button`).toContain(`Button: ${c.button}`);
    }
    expect(approved).toContain(`B: ${WIRED_B.header}`);
    expect(approved).toContain(`Headline B: ${WIRED_B.homeschoolHeadline}`);
    for (const v of ["A", "B"] as const) {
      const p = WIRED_POPUP[v];
      expect(approved).toContain(`Version ${v}. Headline: ${p.headline} / Text: ${p.text} / Buttons: ${p.yes} / ${p.no}`);
    }
  });
  it("internal links: /wired with the placement, never a UTM tag", () => {
    expect(wiredHref("blog_end")).toBe("/wired?p=blog_end");
    expect(JSON.stringify(WIRED_CARDS)).not.toMatch(/utm_/);
  });
});

describe("public since the launch, Wed 2027-01-20 (WIRED_IS_PUBLIC = true)", () => {
  it("is true", () => expect(WIRED_IS_PUBLIC).toBe(true));
  it("the sitemap entry is in; the header keeps its five links (the quiz is My Child's Education's main button)", () => {
    expect(NAV_LINKS.some((l) => l.href.startsWith("/wired"))).toBe(false);
    expect(STATIC_PATHS).toContain("/wired");
  });
  it("every card renders its own /wired link (placement-tagged, no UTM), and no tester invitation is left", async () => {
    const container = await AstroContainer.create();
    for (const placement of Object.keys(WIRED_CARDS)) {
      const html = await container.renderToString(WiredCta, { props: { placement, state: "Arizona" } });
      expect(html, placement).toContain(`href="/wired?p=${placement}"`);
      expect(html, placement).toContain(`data-cta="wired" data-cta-placement="${placement}"`);
      expect(html, placement).not.toContain(WIRED_TESTER_DOOR.href);
      expect(html, placement).not.toContain(WIRED_TESTER_DOOR.note);
      expect(html, placement).not.toMatch(/utm_/);
    }
  });
  it("the exit box now carries the Wired pop-up beside the free-week one (50/50 per visitor)", async () => {
    const container = await AstroContainer.create();
    const exit = await container.renderToString(ExitOffer, { props: { offer: "free_week", placement: "learn_exit" } });
    expect(exit).toContain('id="wired-exit"');
    expect(exit).toContain('id="exit-offer"');
  });
});
