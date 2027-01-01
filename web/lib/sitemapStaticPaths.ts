/**
 * Pre-rendered marketing pages listed in /sitemap.xml (web/pages/sitemap.xml.ts),
 * kept in step with web/pages/*.astro by hand. src/test/sitemapStaticPaths.test.ts
 * (npm test) fails when an indexable page is missing from this list or a listed
 * page no longer exists or has gone noindex.
 *
 * Dynamic routes (/esa/[state], /results/[slug], /herbs/[slug], /curriculum-finder/[slug])
 * are not listed here; the sitemap endpoint generates those from data (guide pages: only
 * the indexable ones, web/lib/guide/guidePages.ts).
 *
 * Excluded on purpose (all noindex):
 *   /partner-sample       - link-only, noindex (on purpose NOT Disallow-ed in
 *                           robots.txt, or crawlers could never read the noindex)
 *   /curriculum           - link-only, noindex
 *   /fpea                 - FPEA 2027 convention offer, reached by the booth QR code only
 *   /mothers-club         - free Starters for Megan Myrick's Mothers Club, link-only
 *   /preorder             - page removed 2026-09-24, redirects to /books (vercel.json)
 *   /books/thank-you      - post-purchase confirmation
 *   /starter/downloads    - post-purchase delivery surface
 *   /starter/thank-you    - post-purchase confirmation
 *   /starter/seedlings/thank-you - post-purchase confirmation (Seedlings)
 *   /back-to-eden/thank-you - post-purchase confirmation (Back to Eden)
 *   /back-to-eden/download  - post-purchase delivery surface (Back to Eden PDFs)
 *   /unschooled-by-design/thank-you - post-purchase confirmation (Unschooled by Design)
 *   /unschooled-by-design/download  - post-purchase delivery surface (its PDF)
 *   /unschooled-by-design/introduction - the free Introduction, opened from the sign-up email
 *   /freebies/sprouts-week-1, /freebies/seedlings-week-1 - free-week delivery
 *                           surfaces linked from the welcome email; the free week
 *                           is reached by signing up on /freebies, not by search
 *   /podcast              - the one address podcast hosts say on air (listener code), for listeners
 *                           not search, like the per-show pages in web/lib/podcastLinks.ts
 *   /herb-activity, /herb-activity/<plant> - the weekly herb activity email sign-up and its twelve weekly
 *                           pages (2026-12-23), link-only for now: reached from the group, /freebies and the email
 *   /404                  - the not-found page (dist/404.html), served with HTTP 404
 */
import { WIRED_IS_PUBLIC } from "../../supabase/functions/_shared/wired-launch";
import { ONLINE_YEAR_ON_SALE } from "./onlineYearLaunch";

export const STATIC_PATHS: readonly string[] = [
  "/",
  "/family-health",
  "/my-childs-education",
  "/where-to-start",
  "/free-resources",
  "/meet-camila",
  "/why-eden",
  "/constitutional-herbalism",
  "/homeschool",
  "/homeschool/herbs",
  "/homeschool/updates",
  "/homeschool/scope-and-sequence",
  "/learn",
  "/curriculum-finder",
  // Wired quiz (W11): in the sitemap only once the quiz is public (the one launch switch).
  ...(WIRED_IS_PUBLIC ? ["/wired"] : []),
  // Online Year (OY9): the two band sales pages, only once the site switch is on (web/lib/onlineYearLaunch.ts).
  ...(ONLINE_YEAR_ON_SALE ? ["/online-year/sprouts", "/online-year/seedlings"] : []),
  "/freebies",
  "/books",
  "/back-to-eden",
  "/unschooled-by-design",
  "/groups",
  "/affiliates",
  "/starter",
  "/starter/seedlings",
  "/contact",
  "/returns",
  "/terms",
  "/privacy",
  "/cookies",
  "/herbs",
  "/esa",
  "/esa/florida",
  "/podcasts",
  "/as-heard-on",
  "/resources",
];
