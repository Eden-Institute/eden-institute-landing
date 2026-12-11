// Privacy page section 10 (Camila's approved copy, 11/19): no child's nickname is ever sent to ad tools.
// The Wired quiz buttons carry the nickname, and Meta's automatic events read button text, so on /wired
// pages the Pixel is told autoConfig=false BEFORE init (2026-12-11). Everywhere else nothing changes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/productionHost", () => ({ thirdPartyTagsAllowed: () => true }));

const calls: unknown[][] = [];

async function loadOn(path: string) {
  window.history.replaceState(null, "", path);
  vi.resetModules();
  calls.length = 0;
  (window as unknown as { fbq?: unknown }).fbq = (...a: unknown[]) => { calls.push(a); };
  const m = await import("@/lib/metaPixel");
  // The loader keeps the stub only if fbq already exists; record what reaches it.
  m.loadMetaPixel();
  return m;
}

beforeEach(() => {
  document.head.innerHTML = "<script></script>";
});
afterEach(() => {
  delete (window as unknown as { fbq?: unknown }).fbq;
  window.history.replaceState(null, "", "/");
});

describe("Meta Pixel on the Wired pages", () => {
  it("wiredPage matches /wired and its pages only", async () => {
    const { wiredPage } = await import("@/lib/metaPixel");
    expect(wiredPage("/wired")).toBe(true);
    expect(wiredPage("/wired/results")).toBe(true);
    expect(wiredPage("/wired-up")).toBe(false);
    expect(wiredPage("/homeschool")).toBe(false);
  });

  it("turns automatic events off before init on /wired", async () => {
    await loadOn("/wired");
    const i = calls.findIndex((c) => c[0] === "init");
    const a = calls.findIndex((c) => c[0] === "set" && c[1] === "autoConfig" && c[2] === false);
    expect(i).toBeGreaterThan(-1);
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(i);
  });

  it("leaves other pages as they were", async () => {
    await loadOn("/homeschool");
    expect(calls.some((c) => c[0] === "init")).toBe(true);
    expect(calls.some((c) => c[0] === "set" && c[1] === "autoConfig")).toBe(false);
  });
});
