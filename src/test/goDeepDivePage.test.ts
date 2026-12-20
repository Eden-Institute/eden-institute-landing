// /go/deep-dive/:slug (2026-12-20): the quiz emails' $4.99 Deep-Dive button lands on a static
// page with the email + one-reminder box, and nothing mints a Stripe session on a page load.
// Until today vercel.json redirected the path to guide-checkout, whose every GET minted a live
// session with no email (27 of 40 left checkouts in 30 days; 8 of them from one crawler on 12/2).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vercelJsonRaw from "../../vercel.json?raw";
import { DEEP_DIVE_PATTERNS, deepDivePatternName, deepDiveShortName } from "../../supabase/functions/_shared/deep-dive-patterns";
import { CONTACT_EMAIL_LABEL, CONTACT_EMAIL_MISSING, REMINDER_BOX_LINE } from "../../web/components/islands/CheckoutContact";
import { route, type VercelConfig } from "./vercelRouting";

const ROOT = join(__dirname, "..", "..");
const PAGE = join(ROOT, "web", "pages", "go", "deep-dive", "[slug].astro");
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

/** The page's markup (after the frontmatter), without HTML comments. */
function markup(): string {
  const src = read(PAGE);
  const body = src.slice(src.indexOf("\n---", 3) + 4);
  return body.replace(/<!--[\s\S]*?-->/g, "");
}

describe("the eight Deep-Dive patterns", () => {
  it("are the quiz's eight slugs, one list for the page and the function", () => {
    expect(Object.keys(DEEP_DIVE_PATTERNS).sort()).toEqual([
      "burning-bowstring",
      "drawn-bowstring",
      "frozen-knot",
      "open-flame",
      "overflowing-cup",
      "pressure-cooker",
      "spent-candle",
      "still-water",
    ]);
    expect(deepDivePatternName(" Frozen-Knot ")).toBe("The Frozen Knot");
    expect(deepDivePatternName("toString")).toBeNull();
    expect(deepDiveShortName("The Still Water")).toBe("Still Water");
  });
});

describe("vercel.json", () => {
  it("no longer redirects /go/deep-dive to guide-checkout (a page load must not mint a session)", () => {
    const config = JSON.parse(vercelJsonRaw) as VercelConfig;
    const hit = route(config, "/go/deep-dive/frozen-knot", () => null);
    expect(JSON.stringify(hit)).not.toContain("guide-checkout");
    expect(vercelJsonRaw).not.toContain("/go/deep-dive");
  });
});

describe("web/pages/go/deep-dive/[slug].astro", () => {
  const html = markup();

  it("posts a real form to guide-checkout (works with no JavaScript)", () => {
    const form = html.match(/<form\b[^>]*>/)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain("action={GUIDE_CHECKOUT_ENDPOINT}");
    expect(read(PAGE)).toContain(
      'const GUIDE_CHECKOUT_ENDPOINT = "https://noeqztssupewjidpvhar.supabase.co/functions/v1/guide-checkout";',
    );
    for (const field of ['name="slug"', 'name="email"', 'name="reminder_consent"', 'name="attribution"']) {
      expect(html, field).toContain(field);
    }
    expect(html).toContain('value="true"');
  });

  it("never blocks the button: no required attribute, no disabled button (the July rule)", () => {
    expect(html).not.toMatch(/\brequired\b/);
    expect(html).not.toMatch(/\bdisabled\b/);
  });

  it("uses only approved words: the buy box's lines, /results' button, the email's description", () => {
    expect(html).toContain("{CONTACT_EMAIL_LABEL}");
    expect(html).toContain("{REMINDER_BOX_LINE}");
    expect(html).toContain("{CONTACT_EMAIL_MISSING}");
    expect(CONTACT_EMAIL_LABEL && REMINDER_BOX_LINE && CONTACT_EMAIL_MISSING).toBeTruthy();
    expect(html).toContain("Get the Deep-Dive Guide, $4.99");
    const description = (s: string) => s.replace(/\s+/g, " ");
    const email = read(join(ROOT, "supabase", "functions", "_shared", "nurture-email-templates.ts"));
    expect(description(email)).toContain(
      "pattern in full: all 10 matched herbs with actions, preparation methods, dosages, and safety notes, plus a caution list, lifestyle and nutrition guidance, and the Biblical framework for your constitution.",
    );
    expect(description(html)).toContain(
      "pattern in full: all 10 matched herbs with actions, preparation methods, dosages, and safety notes, plus a caution list, lifestyle and nutrition guidance, and the Biblical framework for your constitution.",
    );
    expect(read(PAGE)).not.toContain("\u2014");
  });

  it("shows the missing-email and error lines without JavaScript (:target)", () => {
    expect(html).toMatch(/id="email-missing"/);
    expect(html).toMatch(/id="checkout-error"/);
    expect(html).toMatch(/\.dd-msg:target/);
  });

  it("checks the email with the same Stripe-safe rule before posting, and posts once", () => {
    expect(html).toContain("cleanContactEmail(email.value)");
    expect(html).toMatch(/if \(sent\) \{\s*event\.preventDefault\(\);/);
  });

  it("is noindex and counts the button tap", () => {
    expect(html).toContain("noindex={true}");
    expect(html).toContain('data-cta="go-deep-dive-buy"');
  });

  it("keeps the site-wide US reminder rule (server-reported US only, never over a touched box)", () => {
    expect(html).toContain("getVisitorCountry()");
    expect(html).toContain('country === "US"');
    expect(html).toContain("!touched");
  });
});

describe("the quiz emails still link here", () => {
  it("both templates point at /go/deep-dive/<slug>, which is now this page", () => {
    const fns = join(ROOT, "supabase", "functions", "_shared");
    expect(read(join(fns, "nurture-email-templates.ts"))).toContain("https://edeninstitute.health/go/deep-dive/${constitutionSlug}");
    expect(read(join(fns, "lead-track-templates.ts"))).toContain("${SITE}/go/deep-dive/${slug}");
  });
});
