/**
 * First touch skips our own site and the checkout hosts; UTMs are lowercased (marketing audit
 * 2026-11-27, section 5, fix 3; built 2026-11-30).
 *
 * Pins: a return from Stripe / Klarna is never recorded as the referrer (it was, for 30 days, on a
 * returning buyer); an arrival referred by our own site never becomes the first touch, even with
 * UTMs (the post-signup buttons carry utm_source=modal); "Facebook" and "facebook" are one source,
 * on the way in and when a value saved before this change is read back; an external referrer and a
 * tagged link still work exactly as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureFirstTouch, getAttribution, getCheckoutAttribution, resetLastTouchForTests } from "@/lib/attribution";

const SESSION_KEY = "eden_first_touch_v1";
const PERSIST_KEY = "eden_first_touch_30d_v1";

function arrive(url: string, referrer = "") {
  resetLastTouchForTests();
  window.history.replaceState({}, "", url);
  vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);
  const entry = { name: window.location.href, type: "navigate" } as unknown as PerformanceEntry;
  window.performance.getEntriesByType = vi.fn(() => [entry]) as unknown as Performance["getEntriesByType"];
  captureFirstTouch();
}

const at = (path: string) => window.location.origin + path;

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window.performance as unknown as Record<string, unknown>).getEntriesByType;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("first touch: hosts", () => {
  it("a return from Stripe checkout is not a referrer", () => {
    arrive("/online-year/thank-you", "https://checkout.stripe.com/c/pay/cs_live_abc");
    expect(getAttribution()).toEqual({});
  });

  it("Klarna and Stripe subdomains are skipped too; their UTMs (if any) still count", () => {
    arrive("/starter?utm_source=Email&utm_medium=Nurture", "https://js.klarna.com/x");
    expect(getAttribution()).toEqual({ utm_source: "email", utm_medium: "nurture", source_url: at("/starter") });
  });

  it("an arrival referred by our own site is never the first touch, even when tagged", () => {
    arrive("/freebies?utm_source=modal&utm_medium=signup", "https://edeninstitute.health/homeschool");
    expect(getAttribution()).toEqual({});
    arrive("/books", "https://checkout.edeninstitute.health/x");
    expect(getAttribution()).toEqual({});
  });

  it("a real external referrer still becomes the first touch, and a later tagged visit does not replace it", () => {
    arrive("/homeschool", "https://www.facebook.com/");
    arrive("/books?utm_source=pinterest");
    expect(getAttribution()).toEqual({ referrer: "https://www.facebook.com/", source_url: at("/homeschool") });
  });
});

describe("UTM case", () => {
  it("is lowercased and trimmed on the way in", () => {
    arrive("/homeschool?utm_source=%20Facebook%20&utm_medium=Group_Post&utm_campaign=Online_Year&utm_content=ParentingWell");
    expect(getAttribution()).toEqual({
      utm_source: "facebook",
      utm_medium: "group_post",
      utm_campaign: "online_year",
      utm_content: "parentingwell",
      source_url: at("/homeschool"),
    });
  });

  it("a blank UTM is ignored, not stored as an empty source", () => {
    arrive("/homeschool?utm_source=%20%20");
    expect(getAttribution()).toEqual({});
  });

  it("a first touch saved before this change (mixed case) is read back lowercased, in both stores", () => {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ utm_source: "Facebook", referrer: "https://www.facebook.com/" }));
    expect(getCheckoutAttribution()).toMatchObject({ utm_source: "facebook", referrer: "https://www.facebook.com/" });
    window.sessionStorage.clear();
    window.localStorage.setItem(PERSIST_KEY, JSON.stringify({ v: { utm_source: "Pinterest", utm_medium: "Pin" }, exp: Date.now() + 60_000 }));
    expect(getAttribution()).toMatchObject({ utm_source: "pinterest", utm_medium: "pin" });
  });

  it("the last touch is lowercased too", () => {
    arrive("/books?utm_source=Instagram&utm_medium=Bio", "https://l.instagram.com/");
    expect(getCheckoutAttribution().last).toMatchObject({ utm_source: "instagram", utm_medium: "bio" });
  });
});
