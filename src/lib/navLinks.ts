// The one list of header and footer links for the whole site.
//
// Two headers and two footers render from this file: web/components/Navbar.astro
// and web/components/Footer.astro on the Astro marketing pages, and
// src/components/landing/Navbar.tsx and src/components/landing/Footer.tsx on the
// SPA routes (/assessment, /results/*, /apothecary/*). They
// used to carry their own hand-typed copies, and the SPA copies drifted: no
// Freebies link, one header button instead of two, and a footer missing Herb
// Profiles and the ESA link. A visitor crossing from a marketing page into the
// app watched the header change under them.
//
// Keep this module free of runtime imports so the Astro frontmatter, the SPA
// bundle and the tests can all read it without pulling anything else in. The one
// exception is the Wired launch switch, a file with a single constant.
//
// spaRoute: the path is a React Router route in src/App.tsx, so the SPA may use
// a router <Link>. Every other internal href is an Astro page (or "/", which
// Astro serves) and the SPA must reach it with a full page load (<a href>).

import { WIRED_IS_PUBLIC } from "../../supabase/functions/_shared/wired-launch";

export interface SiteLink {
  label: string;
  href: string;
  /** Opens in a new tab (off-site). */
  external?: boolean;
  /** A React Router route in the SPA; safe for <Link>. */
  spaRoute?: boolean;
  /** data-cta value for the click beacon, when the link is a measured CTA. */
  cta?: string;
  /** data-cta-placement for the click beacon (Wired quiz buttons, spec answer 36). */
  ctaPlacement?: string;
}

export interface SiteButton extends SiteLink {
  background: string;
  color: string;
}

/** Header text links, in display order: Camila's five (2026-12-29, "Yes, cut it"). The seven links before them moved,
 *  and every page kept its address:
 *    Freebies, Guides, Curriculum Finder  -> /free-resources
 *    Back to Eden, the herb app, the herb shop, the Pattern Quiz -> /family-health
 *    the Wired quiz -> /my-childs-education (its main button)
 *    the podcasts -> /meet-camila and the homepage
 *    Contact -> the footer
 *  The podcast button that ended this row (NAV_PODCAST) is gone from both headers for the same reason. */
export const NAV_LINKS: readonly SiteLink[] = [
  { label: "Family Health", href: "/family-health", cta: "nav-family-health" },
  { label: "My Child's Education", href: "/my-childs-education", cta: "nav-childs-education" },
  { label: "Shop Curriculum", href: "/homeschool", cta: "nav-curriculum" },
  { label: "Free Resources", href: "/free-resources", cta: "nav-free-resources" },
  { label: "Meet Camila", href: "/meet-camila", cta: "nav-meet-camila" },
];

/** The one header button (2026-12-29): the four-question guide for a mom who isn't sure where to start. */
export const NAV_BUTTONS: readonly SiteButton[] = [
  { label: "Where do I start?", href: "/where-to-start", cta: "nav-where-to-start", background: "#C5A44E", color: "#1C3A2E" },
];

/**
 * The free Facebook group, Biblically Rooted Nature Study (growth plan step 7, approved by Camila 2026-12-23).
 * Always the NUMBER link: the group was renamed 12/19 and a name link can change again.
 */
export const NATURE_STUDY_GROUP_URL = "https://www.facebook.com/groups/1829109941797061";
/** Her approved link words, the same on /freebies and in every footer. */
export const NATURE_STUDY_GROUP_LABEL = "Join the free nature study group";

/**
 * The Wired quiz in the footers (Camila, 2026-12-30). Before launch it is the free tester sign-up, like every other
 * Wired button (web/lib/wiredDoor.ts); WIRED_IS_PUBLIC turns it into the quiz.
 */
export const FOOTER_WIRED: SiteLink = WIRED_IS_PUBLIC
  ? { label: "Wired Quiz", href: "/wired?p=footer", cta: "footer-wired" }
  : { label: "Try the Wired Quiz Free", href: "/wired/pilot", cta: "footer-wired-tester" };

/** Footer policy/utility links, in display order, separated by "|". */
export const FOOTER_LINKS: readonly SiteLink[] = [
  { label: "Why Eden", href: "/why-eden" },
  // 2026-09-28: Search Console found this page "Crawled - currently not indexed" with
  // "Referring page: None detected". No other page linked to it, so Google had no
  // path to it but the sitemap. This puts it one click from every page.
  { label: "Constitutional Herbalism", href: "/constitutional-herbalism" },
  // Site-wide entry to the public monograph set, so /herbs (and through it every
  // profile) is reachable from anywhere a crawler lands.
  { label: "Herb Profiles", href: "/herbs" },
  // The /learn article section (published 2026-09-25): a crawlable path to every guide.
  { label: "Homeschool Guides", href: "/learn" },
  // The curriculum finder (2026-11-19): one click from every page for crawlers.
  { label: "Curriculum Finder", href: "/curriculum-finder", cta: "footer-curriculum-finder" },
  // Both quizzes, one click from every page (Camila, 2026-12-30).
  { label: "Pattern Quiz", href: "/assessment", spaRoute: true, cta: "footer-pattern-quiz" },
  FOOTER_WIRED,
  { label: "Terms & Conditions", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Cookie Policy", href: "/cookies" },
  { label: "Returns & Refunds", href: "/returns" },
  { label: "Contact", href: "/contact" },
  // Site-wide entry to /esa. The ESA hub and state pages hide the shared nav and
  // footer on purpose (see web/pages/esa/[state].astro), so this link is how the
  // rest of the site reaches them. The homepage renders its own footer and
  // repeats this link there.
  { label: "ESA & Scholarship Programs", href: "/esa", cta: "footer-esa" },
  // Off-site (Facebook), so it opens in a new tab; both footers honour `external`.
  { label: NATURE_STUDY_GROUP_LABEL, href: NATURE_STUDY_GROUP_URL, external: true, cta: "footer-nature-study-group" },
];
