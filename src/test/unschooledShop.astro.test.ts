// Unschooled by Design: dark until Camila's go, and what the page sells once it is on (2026-12-28).
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import reactRenderer from "@astrojs/react/server.js";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UBD_BUY_LIVE, UBD_SHOP, ubdOnSale, ubdShippingLine } from "../../web/lib/unschooledShop";

type Page = { default: Parameters<AstroContainer["renderToString"]>[0] };
const pages = import.meta.glob<Page>("../../web/pages/unschooled-by-design{,/introduction}.astro");
const others = import.meta.glob<Page>("../../web/pages/{my-childs-education,free-resources,where-to-start}.astro");

async function render(name: "" | "/introduction" | "my-childs-education" | "free-resources" | "where-to-start"): Promise<string> {
  const c = await AstroContainer.create();
  c.addServerRenderer({ renderer: reactRenderer, name: "@astrojs/react" });
  c.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });
  // The page's code runs again on every render, so its switch is read again.
  return c.renderToString((await (others[`../../web/pages/${name}.astro`] ?? pages[`../../web/pages/unschooled-by-design${name}.astro`])()).default);
}
const SELLING = /\$\d|24\.99|14\.99|data-book-buy|BookCheckoutController|ubd-buy|#editions|schema\.org\/InStock|Available now/;

afterEach(() => vi.unstubAllEnvs());

describe("while it is off (today)", () => {
  it("the switch is off, and a preview flag never opens the production site", () => {
    expect(UBD_BUY_LIVE).toBe(false);
    expect(ubdOnSale({})).toBe(false);
    expect(ubdOnSale({ UBD_PREVIEW: "true" })).toBe(true);
    expect(ubdOnSale({ UBD_PREVIEW: "true", VERCEL_ENV: "production" })).toBe(false);
  });

  it("the page is the coming-soon page: no price and no buy button anywhere, markup included", async () => {
    vi.stubEnv("UBD_PREVIEW", "");
    const html = await render("");
    expect(html).not.toMatch(SELLING);
    expect(html).toContain("Coming in 2027 · A new book by");
    expect(html).toContain("In 2027. Ask for the free Introduction");
    expect((html.match(/data-waitlist-source="unschooled_intro"/g) ?? []).length).toBe(3);
    expect(await render("/introduction")).toContain("The whole book is coming in 2027");
  });
});

describe("once it is on", () => {
  it("shows the approved buy box, with the Introduction as the second button", async () => {
    vi.stubEnv("UBD_PREVIEW", "true");
    vi.stubEnv("VERCEL_ENV", "");
    const html = await render("");
    for (const s of [
      "Available now · A new book by", "Paperback · $24.99", "PDF · $14.99", "Order the paperback", "Get the PDF", "Sold only here.", "Not refundable",
      "A 6 x 9 paperback, 274 pages, printed to order and mailed to you.",
      "Instant download. Every page of the paperback, with chapter bookmarks and quiz links you can tap.",
      'data-book-buy="ubd-paperback-print"', 'data-book-buy="ubd-paperback-digital"',
    ]) expect(html, s).toContain(s);
    expect(html.indexOf('data-cta="ubd-hero-get"')).toBeGreaterThan(0);
    expect(html.indexOf('data-cta="ubd-hero-get"')).toBeLessThan(html.indexOf('data-cta="ubd-hero-intro"'));
    // Nothing left that says the book is still coming.
    expect(html).not.toMatch(/oming in 2027|In 2027\.|first to know|the day the book is ready|the day it(&#39;|')s ready/);
    expect(html).not.toMatch(/pre-?order/i);
    expect(await render("/introduction")).not.toMatch(/oming in 2027|the day it/);
  });

  it("no other page still says the book is coming, and the education page sells it", async () => {
    const all = ["my-childs-education", "free-resources", "where-to-start"] as const;
    vi.stubEnv("UBD_PREVIEW", "");
    expect(await render("my-childs-education")).not.toContain("education-book-buy");
    vi.stubEnv("UBD_PREVIEW", "true");
    vi.stubEnv("VERCEL_ENV", "");
    for (const p of all) expect(await render(p), p).not.toMatch(/oming in 2027|the day the book is ready/);
    expect(await render("my-childs-education")).toMatch(/href="\/unschooled-by-design#editions"[^>]*data-cta="education-book-buy"/);
  }, 60_000);

  it("the page, the PDF record and the print book agree on price and pages", async () => {
    // Plain string paths: these files read Deno.env, which the web type check does not know.
    const shared: string = "../../supabase/functions/_shared";
    const { BOOK_DIGITAL } = await import(/* @vite-ignore */ `${shared}/book-shop`);
    const { luluBookByKey } = await import(/* @vite-ignore */ `${shared}/lulu-config`);
    const [print, pdf] = UBD_SHOP.editions;
    expect(pdf.price).toBe(`$${(BOOK_DIGITAL.ubd_paperback_digital.retailCents / 100).toFixed(2)}`);
    expect(print.blurb).toContain(`${luluBookByKey("pb", "ubd")?.pageCount} pages`);
    const sql = readFileSync("supabase/migrations/20261228190000_unschooled_by_design_shop.sql", "utf8");
    expect(sql).toContain(`'book', ${Math.round(Number(print.price.slice(1)) * 100)},`);
    expect(JSON.stringify(UBD_SHOP)).not.toContain("—");
  });

  it("shows the shipping that checkout charges", () => {
    expect(ubdShippingLine()).toBe("+ $8 shipping");
  });
});
