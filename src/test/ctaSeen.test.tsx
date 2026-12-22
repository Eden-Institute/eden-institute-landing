// "Saw the buy button" (L2 2026-12-19, migration 20261219210000 + src/lib/trackSeen.ts). Pins:
//   - its own private table (RLS, no client access, service_role reads) and an anon-callable writer;
//   - the writer never touches cta_events (the digest's Starter + book clicks alarm counts every cta_events row on
//     /starter; a "seen" row there would blind it), keeps the bot rules, one row per visitor/button/page/day;
//   - watchSeen sends ONE record_cta_seen call, only once half the element is on screen, never record_cta_click;
//   - the Starter buy box watches its own buy button under its data-cta name.
// Fails before the change (no migration, no trackSeen, no wiring).
import { cleanup, render, screen } from "@testing-library/react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn(() => Promise.resolve({ data: null, error: null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...(a as [])), functions: { invoke: vi.fn() } },
}));
vi.mock("@/lib/productionHost", () => ({ firstPartyBeaconsAllowed: () => true }));
vi.mock("@/lib/fbAttribution", () => ({ getFbAttribution: () => ({}) }));
vi.mock("@/lib/attribution", () => ({ getCheckoutAttribution: () => ({}) }));
vi.mock("@/lib/pinterestTag", () => ({ pinTrack: vi.fn(), centsToValue: (c: number) => c / 100 }));
vi.mock("../../web/components/islands/PayOverTime", () => ({ default: () => null }));

// A controllable IntersectionObserver.
type Cb = (entries: Array<{ isIntersecting: boolean; intersectionRatio: number; target: Element }>) => void;
const observers: Array<{ cb: Cb; targets: Element[]; disconnected: boolean }> = [];
class FakeIO {
  private o: { cb: Cb; targets: Element[]; disconnected: boolean };
  constructor(cb: Cb) { this.o = { cb, targets: [], disconnected: false }; observers.push(this.o); }
  observe(t: Element) { this.o.targets.push(t); }
  disconnect() { this.o.disconnected = true; }
  unobserve() {}
  takeRecords() { return []; }
}
const show = (ratio: number) => observers.forEach((o) => !o.disconnected && o.cb(o.targets.map((target) => ({ isIntersecting: ratio > 0, intersectionRatio: ratio, target }))));

import { watchSeen } from "../lib/trackSeen";
import StarterBuyBox from "../../web/components/islands/StarterBuyBox";

beforeEach(() => { rpc.mockClear(); observers.length = 0; vi.stubGlobal("IntersectionObserver", FakeIO); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const dir = join(__dirname, "..", "..", "supabase", "migrations");
const file = readdirSync(dir).find((f) => /_cta_seen\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), "utf8").replace(/--[^\n]*/g, " ") : "";
const fn = sql.match(/create or replace function public\.record_cta_seen\(([\s\S]*?)\$function\$;/i)?.[1] ?? "";

describe("cta_seen: its own private table and writer", () => {
  it("table: RLS on, no client access, service_role reads", () => {
    expect(sql).toMatch(/create table if not exists public\.cta_seen \(/);
    expect(sql).toContain("alter table public.cta_seen enable row level security;");
    expect(sql).toContain("revoke all on table public.cta_seen from anon, authenticated;");
    expect(sql).toContain("grant select on table public.cta_seen to service_role;");
  });

  it("writer: anon may call it; it writes cta_seen only, never cta_events", () => {
    expect(sql).toContain("revoke execute on function public.record_cta_seen(text, text) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.record_cta_seen(text, text) to anon, authenticated, service_role;");
    expect(fn).toContain("insert into public.cta_seen (cta, path, visitor_hash, is_bot)");
    expect(fn).not.toMatch(/cta_events/);
    expect(sql).not.toMatch(/\b(drop|delete\s+from|truncate)\b/i);
  });

  it("writer: bot rules, one row per visitor/button/page/day, only our own button names", () => {
    expect(fn).toContain("v_cta !~ '^[a-z0-9-]{1,60}$'");
    expect(fn).toMatch(/visitor_hash = v_hash and is_bot and occurred_at > now\(\) - interval '1 hour'/);
    expect(sql).toContain("create unique index if not exists cta_seen_once_idx on public.cta_seen (visitor_hash, cta, path);");
    expect(fn).toContain("on conflict (visitor_hash, cta, path) do nothing;");
    // review fix: the cap is per visitor (a site-wide cap let one caller drop everyone's rows), and only Starter/FPEA pages
    expect(fn).toMatch(/where visitor_hash = v_hash and occurred_at > now\(\) - interval '1 hour'\) >= 20 then/);
    expect(fn).not.toMatch(/from public\.cta_seen where occurred_at > now\(\)/);
    expect(fn).toContain("if v_path !~ '^/(starter|fpea)(/[a-z0-9-]*)*/?$' then");
    expect(sql).toContain("revoke all on sequence public.cta_seen_id_seq from anon, authenticated;");
  });

  it.each([
    ["/starter", true], ["/starter/", true], ["/starter/seedlings", true], ["/fpea", true],
    ["/", false], ["/books", false], ["/starterx", false], ["/starter/../admin", false], ["/starter/Seedlings", false],
  ])("documents the path rule: %s accepted %s", (path, ok) => {
    expect(/^\/(starter|fpea)(\/[a-z0-9-]*)*\/?$/.test(path)).toBe(ok);
  });
});

describe("watchSeen", () => {
  it("one record_cta_seen call, only once half is on screen; never record_cta_click", () => {
    const el = document.createElement("button");
    watchSeen(el, "starter-hero-buy");
    show(0.3);
    expect(rpc).not.toHaveBeenCalled();
    show(0.6);
    show(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("record_cta_seen", { p_cta: "starter-hero-buy", p_path: window.location.pathname });
    expect(rpc.mock.calls.some((c) => (c as unknown[])[0] === "record_cta_click")).toBe(false);
  });

  it("does nothing without an element, and stops when cleaned up", () => {
    expect(() => watchSeen(null, "x")()).not.toThrow();
    const stop = watchSeen(document.createElement("div"), "starter-hero-buy");
    stop();
    show(1);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("Starter buy box", () => {
  it("watches its own buy button under its data-cta name", async () => {
    render(<StarterBuyBox cta="starter-hero-buy" wide />);
    const btn = await screen.findByRole("button", { name: /Get the Starter Unit/i });
    expect(observers.some((o) => o.targets.includes(btn))).toBe(true);
    show(1);
    expect(rpc).toHaveBeenCalledWith("record_cta_seen", { p_cta: "starter-hero-buy", p_path: window.location.pathname });
  });

  it("the helper file exists (guards an accidental delete)", () => {
    expect(existsSync(join(__dirname, "..", "lib", "trackSeen.ts"))).toBe(true);
  });
});
