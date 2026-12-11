// Marketing audit 2026-11-27, sec 5, fix 4: the cookieless first-party beacons
// (record_page_view -> page_views, record_cta_click -> cta_events) write only on the
// live site and outside test sessions, the same rule as the third-party tags
// (src/lib/productionHost.ts firstPartyBeaconsAllowed). Three senders are pinned:
//   1. trackCta (the SPA's [data-cta] listener and every explicit funnel moment)
//   2. PageViewTracker (the SPA page view)
//   3. SiteAnalytics (the Astro page view and its keepalive [data-cta] beacon)
// Bots are already flagged server-side (is_bot) and every report filters them.

import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const live = { value: false };
const rpc = vi.fn((..._args: unknown[]) => Promise.resolve({ data: null, error: null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/pinterestTag", () => ({ pinCheckoutOnce: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/productionHost", () => ({
  isProductionHost: () => live.value,
  thirdPartyTagsAllowed: () => live.value,
  firstPartyBeaconsAllowed: () => live.value,
}));

import { trackCta } from "@/lib/trackCta";
import PageViewTracker from "@/components/utils/PageViewTracker";
import SiteAnalytics from "../../web/components/islands/SiteAnalytics";

const fetchMock = vi.fn((..._args: unknown[]) => Promise.resolve(new Response(null, { status: 204 })));

function rpcNames(): string[] {
  return rpc.mock.calls.map((c) => c[0] as string);
}

function ctaFetches(): number {
  return fetchMock.mock.calls.filter((c) => String(c[0]).includes("record_cta_click")).length;
}

function clickCta(name: string): void {
  const btn = document.createElement("button");
  btn.setAttribute("data-cta", name);
  document.body.appendChild(btn);
  btn.click();
  btn.remove();
}

beforeEach(() => {
  rpc.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  live.value = false;
});

describe("trackCta", () => {
  it("writes nothing off the live site or in a test session", () => {
    live.value = false;
    trackCta("checkout-start", { lookupKey: "online_year_sprouts" });
    trackCta("quiz-start");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("writes one record_cta_click on the live site", () => {
    live.value = true;
    trackCta("checkout-start", { lookupKey: "online_year_sprouts" });
    expect(rpcNames()).toEqual(["record_cta_click"]);
  });
});

describe("PageViewTracker (SPA)", () => {
  it("writes no page view off the live site", async () => {
    live.value = false;
    render(
      <MemoryRouter initialEntries={["/quiz"]}>
        <PageViewTracker />
      </MemoryRouter>,
    );
    // Give the effect a tick, then confirm nothing went out.
    await new Promise((r) => setTimeout(r, 0));
    expect(rpcNames()).not.toContain("record_page_view");
  });

  it("writes one page view on the live site", async () => {
    live.value = true;
    render(
      <MemoryRouter initialEntries={["/quiz?utm_source=facebook"]}>
        <PageViewTracker />
      </MemoryRouter>,
    );
    await waitFor(() => expect(rpcNames()).toEqual(["record_page_view"]));
    const args = rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args.p_path).toBe("/quiz");
    expect(args.p_utm_source).toBe("facebook");
  });
});

describe("SiteAnalytics (Astro pages)", () => {
  it("writes no page view and no CTA click off the live site", async () => {
    live.value = false;
    window.history.replaceState(null, "", "/homeschool");
    render(<SiteAnalytics thirdPartyTags={false} />);
    await new Promise((r) => setTimeout(r, 0));
    clickCta("hero-free-week");
    expect(rpcNames()).not.toContain("record_page_view");
    expect(ctaFetches()).toBe(0);
  });

  it("writes the page view and the CTA click on the live site", async () => {
    live.value = true;
    window.history.replaceState(null, "", "/homeschool");
    render(<SiteAnalytics thirdPartyTags={false} />);
    await waitFor(() => expect(rpcNames()).toContain("record_page_view"));
    clickCta("hero-free-week");
    expect(ctaFetches()).toBe(1);
    const body = JSON.parse(String((fetchMock.mock.calls.find((c) => String(c[0]).includes("record_cta_click"))![1] as RequestInit).body));
    expect(body.p_cta).toBe("hero-free-week");
    expect(body.p_path).toBe("/homeschool");
  });

  // Privacy page section 10 (approved 11/19): "the teen page has no tracking or ad tools" (2026-12-11).
  it("the teen's Wired page sends nothing, even on the live site", async () => {
    live.value = true;
    window.history.replaceState(null, "", "/wired/teen");
    render(<SiteAnalytics thirdPartyTags={false} />);
    await new Promise((r) => setTimeout(r, 20));
    clickCta("teen-start");
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
});
