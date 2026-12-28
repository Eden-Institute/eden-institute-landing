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
// bundle and the tests can all read it without pulling anything else in. (One exception, 2026-11-20:
// the Wired launch switch, a constant in a file with no imports of its own.)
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

/** Wired quiz header link (W11, approved copy version A). In NAV_LINKS only when WIRED_IS_PUBLIC. */
export const WIRED_NAV_LINK: SiteLink = { label: "Wired Quiz", href: "/wired?p=header", cta: "wired", ctaPlacement: "header" };

/** Header text links, in display order. */
export const NAV_LINKS: readonly SiteLink[] = [
  { label: "Homeschool Curriculum", href: "/homeschool" },
  // 2026-09-28: "Printed Curriculum" (/books) removed from the header, founder: "it is
  // confusing" next to Homeschool Curriculum. /books is still reached from the band
  // chooser on /homeschool, the /learn articles and the book pages.
  // Top of funnel. Sits next to the curriculum link because the freebies ARE Eden's Table
  // sample weeks, and because /homeschool has had no free entry point since #364.
  { label: "Freebies", href: "/freebies" },
  // 2026-10-13 (founder: "add Guides to the top menu"): the /learn article section, until
  // then reachable only from the footer ("Homeschool Guides"). Sits with the other
  // homeschool links, before the adult and app links.
  { label: "Guides", href: "/learn" },
  // 2026-11-19 (founder: "make it public and make sure it ranks"): the public curriculum finder.
  { label: "Curriculum Finder", href: "/curriculum-finder", cta: "nav-curriculum-finder" },
  // Wired quiz W11 (approved 2026-11-19, version A "Wired Quiz", placement header): shown only once the quiz
  // is public (WIRED_IS_PUBLIC, the one launch switch). Internal link: no UTM; counted by the click beacon.
  ...(WIRED_IS_PUBLIC ? [WIRED_NAV_LINK] : []),
  // 2026-10-14 (founder: "change Adult Courses to Adult Resources, I am only selling the
  // books"): the adult course is retired, so this goes to the Back to Eden book page.
  // /courses redirects there too (vercel.json). The separate "Buy the Book" link
  // (same page, cta nav-buy-book) came out the same day, founder: one adult link, not two.
  { label: "Adult Resources", href: "/back-to-eden", cta: "nav-adult-resources" },
  { label: "Herb Reference App", href: "/apothecary", spaRoute: true },
  { label: "Contact", href: "/contact" },
];

/** Header buttons, in display order (desktop row and the end of the mobile menu). */
export const NAV_BUTTONS: readonly SiteButton[] = [
  // 2026-12-17 (founder tap "Yes, build it"): one button that opens the shop chart on /homeschool
  // (BandChooser, #choose-band): all four ways to get Eden's Table, free week, $39 Starter, Online Year
  // and $249 printed, each with its own buy button, and the "Compare all four" table under them. The
  // prices live in web/lib/compareOptions.ts, never in this label. Until now the header had no way to
  // buy the curriculum: "Homeschool Curriculum" opens the top of /homeschool and the only shop button
  // sold herbs. Same forest as the herbs button, so the two "Shop" buttons read as a pair.
  // Internal link: no UTM; counted by the click beacon.
  { label: "Shop the Curriculum", href: "/homeschool#choose-band", cta: "nav-shop-curriculum", background: "#2E3D32", color: "#FAF8F3" },
  { label: "Shop Quality Herbs", href: "/homeschool/herbs", background: "#2E3D32", color: "#FAF8F3" },
  {
    label: "Discover your Body Pattern",
    href: "/assessment",
    spaRoute: true,
    // The highest-frequency quiz entry, measured by the [data-cta] beacon (CRO Phase 4).
    cta: "nav-take-quiz",
    background: "#C5A44E",
    color: "#1C3A2E",
  },
];

/** The podcast link (founder, 2026-09-18: "Listen to the Podcast"; 2026-12-10: "Listen to the Podcasts", now that
    the page carries both shows' trailers, Tales & Table Talk and the Crunchy Christian Podcast), at the top of the
    site). On wide screens it ends the second header row as a small button in the
    Tales & Table Talk colours (Espresso ground, Linen text, per
    TTT_Brand_Guide_v1_2026-09-13); in the mobile menu it follows the text links,
    before the header buttons. It goes to Camila's own page on this site (2026-12-10: /podcasts, both shows side by
    side; /tales-and-table-talk forwards there), not the network show pages. */
export const NAV_PODCAST: SiteButton = {
  label: "Listen to the Podcasts",
  href: "/podcasts",
  cta: "nav-podcast",
  background: "#2A231E",
  color: "#F5EDD6",
};

/**
 * The free Facebook group, Biblically Rooted Nature Study (growth plan step 7, approved by Camila 2026-12-23).
 * Always the NUMBER link: the group was renamed 12/19 and a name link can change again.
 */
export const NATURE_STUDY_GROUP_URL = "https://www.facebook.com/groups/1829109941797061";
/** Her approved link words, the same on /freebies and in every footer. */
export const NATURE_STUDY_GROUP_LABEL = "Join the free nature study group";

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
