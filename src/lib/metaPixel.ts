// Meta Pixel (consent-gated). The Pixel script is injected ONLY after the user
// grants marketing consent via the cookie banner — never on initial load. This
// keeps us aligned with the Cookie Policy's "marketing cookies only with
// explicit consent" promise.
//
// Pixel ID 1535058498232762 (Eden Institute, Meta Events Manager).
//
// Live site only (2026-10-02): on a Vercel preview or localhost the Pixel is
// never injected, so every metaTrack/metaPageView there is a no-op. Meta has no
// hostname filter to catch preview traffic after the fact. See productionHost.ts.

import { thirdPartyTagsAllowed } from "@/lib/productionHost";

const PIXEL_ID = "1535058498232762";
let injected = false;

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
  }
}

/** Inject + init the Pixel. Idempotent. Does NOT fire PageView — callers do. */
export function loadMetaPixel(): void {
  if (injected || typeof window === "undefined" || !thirdPartyTagsAllowed()) return;
  injected = true;
  /* Meta's standard loader snippet. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (function (f: any, b: any, e: string, v: string, n?: any, t?: any, s?: any) {
    if (f.fbq) return;
    n = f.fbq = function () {
      // Meta's canonical loader, kept verbatim so it stays diffable against
      // their published snippet. Do not "modernize" it.
      // eslint-disable-next-line prefer-rest-params, @typescript-eslint/no-unused-expressions, prefer-spread
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
    };
    if (!f._fbq) f._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    t = b.createElement(e);
    t.async = true;
    t.src = v;
    s = b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t, s);
  })(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
  // On the Wired quiz pages the buttons carry the child's nickname ("A great fit for how God wired [Nickname]").
  // Meta's automatic events read button text, so they are switched off there before init: the privacy page,
  // section 10, says no child's nickname is ever sent to ad tools (2026-12-11). Our own named events still fire.
  if (wiredPage(window.location.pathname)) window.fbq?.("set", "autoConfig", false, PIXEL_ID);
  window.fbq?.("init", PIXEL_ID);
}

/** The Wired quiz pages (/wired and everything under it). */
export function wiredPage(path: string): boolean {
  return path === "/wired" || path.startsWith("/wired/");
}

/** Fire a PageView (no-op until the Pixel has been loaded with consent). */
export function metaPageView(): void {
  if (injected) window.fbq?.("track", "PageView");
}

/** Fire a standard/custom event (no-op until loaded). e.g. metaTrack("Lead"). */
export function metaTrack(
  event: string,
  params?: Record<string, unknown>,
  eventID?: string,
): void {
  // eventID lets Meta dedupe this browser event against the server-side
  // Conversions API event that carries the same id.
  if (injected) window.fbq?.("track", event, params, eventID ? { eventID } : undefined);
}
