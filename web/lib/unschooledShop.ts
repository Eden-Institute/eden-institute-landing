// Selling Unschooled by Design on /unschooled-by-design (2026-12-28).
//
// TWO SWITCHES, both Camila's go:
//   UBD_BUY_LIVE here         what the page shows
//   UBD_SHOP_LIVE (secret)    what create-checkout accepts (supabase/functions/_shared/book-shop.ts)
// Turn the server on first, then this one. While this is false the page is the coming-soon page, and no price
// or buy button is written into it, not even hidden.
//
// PREVIEW: build or run the site with UBD_PREVIEW=true (never honoured on the production deployment). With the
// E2E token in localStorage the buttons then use Stripe test mode, like Back to Eden's.
//
// COPY: Books/Unschooled by Design/Unschooled_by_Design_Launch_Copy.md section 2, word for word. Lines marked
// NEW are not in it and need Camila's OK before launch.
import { printShippingCents } from "../../supabase/functions/_shared/print-pricing";
import { RETURN_POLICY, printOfferPolicies } from "./merchantOffer";
import { UBD, UBD_INTRO_ATTRS } from "./unschooledBook";

export const UBD_BUY_LIVE: boolean = false;

/** `env` is only for the test. */
export function ubdOnSale(env: Record<string, string | undefined> = typeof process === "undefined" ? {} : process.env): boolean {
  return UBD_BUY_LIVE || (env.UBD_PREVIEW === "true" && env.VERCEL_ENV !== "production");
}

export const UBD_SHOP = {
  status: "Available now",
  /** The launch email's own button words. */
  heroButton: "Get the book",
  soldOnly: "Sold only here.",
  /** NEW: under the PDF, the words Back to Eden's PDF row uses. */
  pdfNote: "Not refundable",
  /** NEW: the current description with its "Coming in 2027." sentence replaced by the editions line. */
  metaDescription:
    "Your child was not made to fit a curriculum. The new book from Camila Johnson, M.Ed.: the nine ways God wires a child and four steps to plan your homeschool from your child, not from a test. Paperback and PDF, sold only here. Read the Introduction free.",
  /** NEW: heading of the box under the free Introduction. */
  introHeading: "The whole book is available now",
  editions: [
    {
      id: "ubd-paperback-print",
      sku: "ubd_paperback_print",
      cta: "ubd-buy-paperback-print",
      name: "Paperback",
      price: "$24.99",
      blurb: "A 6 x 9 paperback, 274 pages, printed to order and mailed to you.",
      button: "Order the paperback",
    },
    {
      id: "ubd-paperback-digital",
      sku: "ubd_paperback_digital",
      cta: "ubd-buy-paperback-digital",
      name: "PDF",
      price: "$14.99",
      blurb: "Instant download. Every page of the paperback, with chapter bookmarks and quiz links you can tap.",
      button: "Get the PDF",
    },
  ],
} as const;

/** The pop-up without "you'll be the first to know the day the book is ready", which stops being true. */
export const UBD_INTRO_ATTRS_LIVE = {
  ...UBD_INTRO_ATTRS,
  "data-waitlist-subtitle": "The Introduction to Unschooled by Design comes to your inbox right away.",
  "data-waitlist-success-subtitle": "The Introduction is on its way now.",
} as const;

/** The free-Introduction pop-up for every page that offers it: it stops saying the book is on its way once it is on sale. */
export const ubdIntroAttrs = (onSale: boolean = ubdOnSale()) => (onSale ? UBD_INTRO_ATTRS_LIVE : UBD_INTRO_ATTRS);

/** "+ $X shipping", as Back to Eden shows it. Null only if its shipping rule (print-pricing.ts) is gone. */
export function ubdShippingLine(): string | null {
  const cents = printShippingCents([{ sku: "ubd_paperback_print", qty: 1 }]);
  return cents == null ? null : `+ $${(cents / 100).toFixed(2).replace(/\.00$/, "")} shipping`;
}

/** The two editions for search engines. Only ever called when the book is on sale. */
export function ubdOffers(url: string) {
  return UBD_SHOP.editions.map((e) => {
    const print = e.sku === "ubd_paperback_print";
    return {
      "@type": "Book",
      name: `${UBD.title}: ${UBD.subtitle}`,
      bookFormat: print ? "https://schema.org/Paperback" : "https://schema.org/EBook",
      offers: {
        "@type": "Offer",
        price: e.price.slice(1),
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${url}#editions`,
        seller: { "@type": "Organization", name: "Rooted in Faith Ventures LLC" },
        ...(print
          ? ubdShippingLine() ? printOfferPolicies(e.sku) : {}
          : { hasMerchantReturnPolicy: RETURN_POLICY }),
      },
    };
  });
}
