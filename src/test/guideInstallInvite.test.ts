import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUIDE_INVITE } from "../../web/lib/guideInstallInvite";

const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
const invite = readFileSync("web/components/GuideInstallInvite.astro", "utf8");
const layout = readFileSync("web/layouts/MarketingLayout.astro", "utf8");
const page = readFileSync("web/pages/curriculum-finder/[slug].astro", "utf8");
const finder = readFileSync("web/pages/curriculum-finder.astro", "utf8");

describe("Eden Guide web app (punch #470, founder decisions 2026-11-22)", () => {
  it("manifest matches the approved decisions", () => {
    expect(manifest.id).toBe("/curriculum-finder");
    expect(manifest.name).toBe("Eden Guide");
    expect(manifest.short_name).toBe("Eden Guide");
    expect(manifest.start_url).toBe("/curriculum-finder");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#1C3A2E");
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(JSON.stringify(manifest)).not.toMatch(/utm_/);
  });

  it("the layout links the manifest and tags installed visits for GA4", () => {
    expect(layout).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(layout).toContain("gtag('config', 'G-5DVHEZPKL0', { display_mode: edenDisplayMode });");
  });

  it("invitation words are the approved ones, on guide pages only, no service worker", () => {
    expect(GUIDE_INVITE.android).toBe("Want this guide on your phone? Add it to your home screen and it opens like an app.");
    expect(GUIDE_INVITE.ios).toBe("Want this guide on your phone? Tap Share, then Add to Home Screen.");
    expect(GUIDE_INVITE.add).toBe("Add Eden Guide");
    expect(GUIDE_INVITE.no).toBe("No thanks");
    expect(page).toContain("<GuideInstallInvite />");
    expect(finder).not.toContain("GuideInstallInvite");
    expect(invite).not.toMatch(/serviceWorker|utm_/);
    expect(invite).toContain('data-cta="guide_app"');
    expect(invite).toContain("display-mode: standalone");
  });
});
