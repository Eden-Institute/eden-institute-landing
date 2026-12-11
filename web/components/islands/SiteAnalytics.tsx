// Marketing-page analytics + consent, mounted once per page as a client island.
// Replaces what App.tsx mounts globally in the SPA (PageViewTracker,
// MetaPixelTracker, ConsentBanner) for routes Astro now owns. On Astro pages
// every navigation is a full page load, so a single mount-time fire is the
// correct equivalent of the SPA's per-route effects — no router needed.
//
// All window/localStorage/Supabase access happens inside useEffect or event
// handlers (never during render) so server-side rendering of this island stays
// safe. Reuses the exact consent + Pixel libraries the SPA uses.

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getMarketingConsent } from "@/lib/consent";
import { loadMetaPixel, metaPageView } from "@/lib/metaPixel";
import { ConsentBannerView } from "@/components/ConsentBanner";
import { captureFirstTouch } from "@/lib/attribution";
import { startMerchantWidgetAfterAccept } from "@/lib/merchantWidget";
import { partnerPromoCode } from "../../lib/partnerPromo";
import { installClientErrorBeacon } from "@/lib/clientErrorBeacon";
import { affiliateClick } from "@/lib/affiliateClick";
import { firstPartyBeaconsAllowed } from "@/lib/productionHost";

const SKIP_PREFIXES = ["/founder", "/apothecary/auth", "/apothecary/account"];
/** No tracking of ANY kind, first-party included: no first-touch record, page view, click or error beacon.
 *  The teen's own Wired page (privacy page section 10, Camila's approved copy 11/19: "the teen page has no
 *  tracking or ad tools"). Its third-party tags were already off (noThirdPartyTags); 2026-12-11. */
export const NO_TRACKING_PREFIXES = ["/wired/teen"];

/**
 * CRO Phase 4: cookieless CTA click beacon for Astro pages. Every internal
 * CTA click here triggers a full page unload, which can abort an ordinary
 * in-flight fetch, so the click goes out as a keepalive fetch, which the
 * browser finishes after the page is gone.
 *
 * Not navigator.sendBeacon: a beacon always sends credentials, Supabase
 * answers CORS with `Access-Control-Allow-Origin: *`, and browsers refuse a
 * wildcard on a credentialed request. The JSON body made the beacon a
 * preflighted request, so the preflight failed and the POST never left:
 * Astro-page clicks were lost from #249 (2026-07-02) until this fix.
 * credentials: "omit" is what makes the wildcard acceptable, and it matches
 * the page-view RPC below, which supabase-js sends without credentials and
 * which records fine.
 *
 * Same privacy posture as the page-view beacon: the RPC hashes IP/UA
 * server-side, nothing identifying leaves the function, no consent gate
 * applies.
 */
function beaconCtaClick(cta: string, path: string, placement: string | null = null): void {
  // Live site, non-test sessions only (marketing audit sec 5, fix 4, 2026-11-30).
  if (!firstPartyBeaconsAllowed()) return;
  try {
    void fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/record_cta_click`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      },
      // p_placement (W1, 4-argument record_cta_click): which button on the page, e.g. header vs exit_popup.
      body: JSON.stringify({ p_cta: cta, p_path: path, p_lookup_key: null, ...(placement ? { p_placement: placement.slice(0, 60) } : {}) }),
      keepalive: true,
      credentials: "omit",
    }).catch(() => {});
  } catch {
    // Analytics never break the page.
  }
}

interface Props {
  /** False on a private page (MarketingLayout noThirdPartyTags: /starter/downloads,
   *  /partner-sample). The page then loads no Meta Pixel, even for a visitor who
   *  clicked Accept elsewhere, and shows no cookie banner, because the layout has
   *  already left out Google Analytics, GTM and the Pinterest tag and nothing
   *  left needs consent. The cookieless first-party page view (the path, the
   *  referrer and the utm_* values, never the t or k credential) and the CTA
   *  click beacon still run. Defaults to true. */
  thirdPartyTags?: boolean;
  /** Google's store badge (src/lib/merchantWidget.ts), loaded once the visitor
   *  has tapped Accept. MarketingLayout turns it on for public pages only: off
   *  on a noindex page (the thank-you pages carry the review opt-in) and on a
   *  private no-tags page. Defaults to false. */
  storeBadge?: boolean;
}

export default function SiteAnalytics({ thirdPartyTags = true, storeBadge = false }: Props) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (NO_TRACKING_PREFIXES.some((p) => window.location.pathname.startsWith(p))) return;
    // 0. Record first-touch attribution before anything else, so a visitor who
    //    lands on a tagged link and navigates before signing up is still
    //    credited to the link rather than to this site.
    captureFirstTouch();
    // 0b. A partner's ?promo= code, remembered for this visit so the buy boxes on any later
    //     page send it to checkout (web/lib/partnerPromo.ts, 2026-11-17). A discount code the
    //     family brought with them, kept in this tab only: functional, no consent needed.
    partnerPromoCode();
    // 0c. Browser error report (src/lib/clientErrorBeacon.ts, 2026-11-17): this site's own script errors,
    //     uncaught promise failures and edge-function calls that fail. Cookieless, no consent gate, every page.
    installClientErrorBeacon({
      supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
      key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    });

    // 1. Cookieless first-party page view (no consent required). Live site and
    //    non-test sessions only (marketing audit sec 5, fix 4, 2026-11-30).
    const path = window.location.pathname;
    if (!SKIP_PREFIXES.some((p) => path.startsWith(p)) && firstPartyBeaconsAllowed()) {
      const params = new URLSearchParams(window.location.search);
      void supabase
        .rpc("record_page_view" as never, {
          p_path: path,
          p_referrer: document.referrer || null,
          p_utm_source: params.get("utm_source"),
          p_utm_medium: params.get("utm_medium"),
          p_utm_campaign: params.get("utm_campaign"),
          p_utm_content: params.get("utm_content"),
        } as never)
        .then(
          () => {},
          () => {},
        );
    }

    // 1b. CRO Phase 4: delegated [data-cta] click beacon (capture phase so
    // no future stopPropagation can hide a CTA from measurement).
    let lastKey = "";
    let lastAt = 0;
    let lastAff = "";
    let lastAffAt = 0;
    const clickHandler = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || typeof target.closest !== "function") return;
      // Affiliate and sponsored outbound links (2026-11-27, src/lib/affiliateClick.ts): one extra row naming the
      // program and the item. The link is not touched, so commission credit is unchanged.
      const link = target.closest("a[href]");
      if (link) {
        const aff = affiliateClick(link.getAttribute("href"), link.getAttribute("rel"), window.location.href);
        if (aff) {
          const affKey = `${aff.cta}|${aff.placement}|${window.location.pathname}`;
          const t = Date.now();
          if (affKey !== lastAff || t - lastAffAt >= 800) {
            lastAff = affKey;
            lastAffAt = t;
            beaconCtaClick(aff.cta, window.location.pathname, aff.placement);
          }
        }
      }
      const el = target.closest("[data-cta]");
      if (!el) return;
      const cta = el.getAttribute("data-cta");
      if (!cta) return;
      const key = `${cta}|${window.location.pathname}`;
      const now = Date.now();
      if (key === lastKey && now - lastAt < 800) return;
      lastKey = key;
      lastAt = now;
      beaconCtaClick(cta, window.location.pathname, el.getAttribute("data-cta-placement"));
    };
    document.addEventListener("click", clickHandler, true);

    const cleanup = () => document.removeEventListener("click", clickHandler, true);

    // A private page stops here: no Meta Pixel and no banner (see Props).
    if (!thirdPartyTags) return cleanup;

    // 2. Consent-gated Meta Pixel PageView (returning consented visitors).
    if (getMarketingConsent() === "granted") {
      loadMetaPixel();
      metaPageView();
    }

    // 3. Show the consent banner only if the visitor hasn't chosen yet.
    if (getMarketingConsent() === null) setVisible(true);

    // 4. Google's store badge, never while the banner is up: now for a visitor
    //    who accepted earlier, or the moment they tap Accept.
    const stopBadge = storeBadge ? startMerchantWidgetAfterAccept() : () => {};

    return () => {
      cleanup();
      stopBadge();
    };
  }, [thirdPartyTags, storeBadge]);

  if (!visible || !thirdPartyTags) return null;

  // The shared banner (src/components/ConsentBanner.tsx) stores the choice,
  // applies it to Google Analytics and the Pinterest tag (default on, Decline
  // turns them off; the layout's inline script re-applies a stored Decline on
  // every load) and loads the Meta Pixel on Accept.
  return <ConsentBannerView onChoice={() => setVisible(false)} />;
}
