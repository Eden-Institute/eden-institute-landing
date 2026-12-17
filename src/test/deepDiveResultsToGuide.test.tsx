// Regression 2026-12-17: the /results/:slug "Get the Deep-Dive Guide, $4.99" button went
// straight to /go/deep-dive/:slug (guide-checkout -> Stripe), which skips the email and the
// one-reminder box, so a shopper who left at Stripe could never get the reminder. It now opens
// the guide page's own buy box, /guide/:slug#buy-guide, which asks for both before Stripe.
//   - the static /results page links to /guide/<slug>#buy-guide, never to /go/deep-dive
//   - nothing on the site (web/, src/ outside tests) links a shopper to /go/deep-dive
//     (the quiz emails still do; they are Lane 1's, see supabase/functions/_shared)
//   - /guide/:slug#buy-guide lands on the box that holds the email field and the buy button

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn(async () => ({ data: {}, error: null })) } },
}));
vi.mock("@/components/landing/Navbar", () => ({ default: () => null }));
vi.mock("@/components/guide/GuideTemplate", () => ({ default: () => null }));
vi.mock("@/lib/checkoutSession", () => ({ readCheckoutSessionId: () => null }));

import GuideLanding from "@/pages/GuideLanding";
import ScrollToTop from "@/components/utils/ScrollToTop";
import { CONTACT_EMAIL_LABEL } from "../../web/components/islands/CheckoutContact";

const ROOT = join(__dirname, "..", "..");
const RESULTS_PAGE = join(ROOT, "web", "pages", "results", "[slug].astro");

function siteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "test" || name === "node_modules" ? [] : siteFiles(p);
    return /\.(astro|tsx?|jsx?)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

/** The markup of a .astro file, with its frontmatter and HTML comments removed. */
function markup(path: string): string {
  const src = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const body = src.startsWith("---") ? src.slice(src.indexOf("\n---", 3) + 4) : src;
  return body.replace(/<!--[\s\S]*?-->/g, "");
}

describe("/results/:slug Deep-Dive button", () => {
  it("opens the guide page's buy box, not Stripe", () => {
    const html = markup(RESULTS_PAGE);
    const button = html.match(/<a\b[^>]*>\s*Get the Deep-Dive Guide, \$4\.99\s*<\/a>/);
    expect(button, "the $4.99 button is on the page").not.toBeNull();
    expect(button![0]).toContain("href={`/guide/${slug}#buy-guide`}");
    expect(button![0]).toContain('data-cta="results-deep-dive-guide"');
    expect(button![0]).not.toContain("/go/deep-dive");
  });

  it("nothing on the site sends a shopper to /go/deep-dive (it skips the email + reminder box)", () => {
    // A link is the path at the start of a string or template ("/go/..., '/go/..., `/go/...);
    // comments that only name the route (e.g. "vercel.json redirects /go/deep-dive") do not count.
    const link = /["'`]\/go\/deep-dive/;
    const files = [...siteFiles(join(ROOT, "web")), ...siteFiles(join(ROOT, "src"))];
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((p) => link.test(p.endsWith(".astro") ? markup(p) : readFileSync(p, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("/guide/:slug#buy-guide", () => {
  let scrolledTo: Element[] = [];
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  beforeEach(() => {
    scrolledTo = [];
    localStorage.clear();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolledTo.push(this);
    });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  it("lands on the box with the email field and the buy button", async () => {
    const path = "/guide/frozen-knot#buy-guide";
    window.history.replaceState(null, "", path);
    render(
      <MemoryRouter initialEntries={[path]}>
        <ScrollToTop />
        <Routes>
          <Route path="/guide/:constitutionSlug" element={<GuideLanding />} />
        </Routes>
      </MemoryRouter>,
    );
    const buy = await screen.findByRole("button", { name: /Get Your .+ Guide, \$4\.99/ });
    const box = document.getElementById("buy-guide");
    expect(box).not.toBeNull();
    expect(box!.contains(buy)).toBe(true);
    expect(box!.contains(screen.getByLabelText(CONTACT_EMAIL_LABEL))).toBe(true);
    expect(box!.className).toContain("scroll-mt-24");
    expect(scrolledTo).toContain(box);
  });
});
