import { supabase } from "@/integrations/supabase/client";
import { firstPartyBeaconsAllowed } from "@/lib/productionHost";

/**
 * watchSeen: record ONE "saw it" row the first time at least half of `el` is on screen (L2 2026-12-19).
 *
 * Why: 21 of 40 real Starter visitors in 30 days clicked nothing and left, and nothing could tell whether they ever saw
 * the $39 button. Rows go to cta_seen through record_cta_seen (migration 20261219210000), NOT to cta_events: the
 * digest's Starter + book clicks alarm counts every cta_events row on /starter, so a "seen" row there would blind it.
 *
 * Same rules as trackCta: live site and non-test sessions only, cookieless (the server derives the daily salted hash),
 * fire-and-forget, never throws. Returns a cleanup that stops watching.
 */
export function watchSeen(el: Element | null, cta: string, threshold = 0.5): () => void {
  if (!el || !cta || typeof window === "undefined" || typeof IntersectionObserver === "undefined") return () => {};
  if (!firstPartyBeaconsAllowed()) return () => {};
  let done = false;
  const io = new IntersectionObserver(
    (entries) => {
      if (done || !entries.some((e) => e.isIntersecting && e.intersectionRatio >= threshold)) return;
      done = true;
      io.disconnect();
      try {
        void supabase
          .rpc("record_cta_seen", { p_cta: cta, p_path: window.location.pathname })
          .then(
            () => {},
            () => {},
          );
      } catch {
        /* analytics never breaks the page */
      }
    },
    { threshold: [threshold] },
  );
  io.observe(el);
  return () => {
    done = true;
    io.disconnect();
  };
}
