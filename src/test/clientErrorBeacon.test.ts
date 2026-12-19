/**
 * src/lib/clientErrorBeacon.ts: the browser error report (2026-11-17, Lane 2 area 16 E1).
 *
 * What must hold: only this site's own errors and real function failures are reported
 * (never another site's script, a browser extension, or an expected 400/409/422/429 refusal);
 * the page path goes without its query string; at most 5 reports leave a page and the same
 * error goes once; the report itself never passes through the wrapper; and the wrapped fetch
 * hands every response and every failure back to the caller unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetClientErrorBeaconForTests,
  functionNameFromUrl,
  installClientErrorBeacon,
  LEAVE_GRACE_MS,
  isFunctionFailure,
  rejectionReport,
  shouldReportError,
  stripToPath,
} from "@/lib/clientErrorBeacon";

const SB = "https://noeqztssupewjidpvhar.supabase.co";
const ORIGIN = window.location.origin;

describe("clientErrorBeacon helpers", () => {
  it("names only OUR edge functions", () => {
    expect(functionNameFromUrl(`${SB}/functions/v1/create-checkout`, SB)).toBe("create-checkout");
    expect(functionNameFromUrl(`${SB}/functions/v1/resend-waitlist?x=1`, SB)).toBe("resend-waitlist");
    expect(functionNameFromUrl(`${SB}/rest/v1/rpc/record_page_view`, SB)).toBeNull();
    expect(functionNameFromUrl("https://evil.example/functions/v1/create-checkout", SB)).toBeNull();
    expect(functionNameFromUrl(`${SB}/functions/v1/create-checkout`, "")).toBeNull();
  });

  it("keeps the path only: no host, no query string, no fragment", () => {
    expect(stripToPath("https://edeninstitute.health/_astro/Buy.abc.js?v=2#x")).toBe("/_astro/Buy.abc.js");
    expect(stripToPath("/partner-sample?k=SECRET")).toBe("/partner-sample");
    expect(stripToPath(null)).toBeNull();
  });

  it("reports this site's own script errors and nothing else", () => {
    expect(shouldReportError("TypeError: x is undefined", `${ORIGIN}/_astro/a.js`, ORIGIN)).toBe(true);
    expect(shouldReportError("TypeError: x", "https://connect.facebook.net/en_US/fbevents.js", ORIGIN)).toBe(false);
    expect(shouldReportError("TypeError: x", "chrome-extension://abc/content.js", ORIGIN)).toBe(false);
    expect(shouldReportError("Script error.", `${ORIGIN}/_astro/a.js`, ORIGIN)).toBe(false);
    expect(shouldReportError("ResizeObserver loop completed with undelivered notifications.", `${ORIGIN}/a.js`, ORIGIN)).toBe(false);
    expect(shouldReportError("TypeError: x", "", ORIGIN)).toBe(false);
  });

  it("ignores Firefox for iPhone's reader-mode script, which runs inside our pages (2026-12-18)", () => {
    // The two messages the Lead Digest health check counted on 12/9 and 12/18 (client_errors), same-origin as reported.
    for (const m of ["ReferenceError: Can't find variable: __firefox__", "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')"]) {
      expect(shouldReportError(m, `${ORIGIN}/partner-sample`, ORIGIN), m).toBe(false);
      expect(shouldReportError(m, "", ORIGIN), m).toBe(false);
    }
    // Our own errors on the same pages still report.
    expect(shouldReportError("TypeError: firefoxish is undefined", `${ORIGIN}/_astro/a.js`, ORIGIN)).toBe(true);
  });

  it("ignores scripts that phone browsers and add-ons inject into our pages (2026-12-19)", () => {
    // The exact client_errors messages (60 days to 12/19): crypto-wallet in-app browser x5, Dark Reader x1, iOS in-app
    // browser bridge x1. 12/18's two on /starter/downloads made the 12/19 digest say "System check needs you".
    for (const m of [
      "TypeError: undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
      "ReferenceError: Can't find variable: DarkReader",
      "TypeError: undefined is not an object (evaluating 'window.webkit.messageHandlers')",
    ]) {
      expect(shouldReportError(m, `${ORIGIN}/starter/downloads`, ORIGIN), m).toBe(false);
      const r = new TypeError(m.replace(/^\w+: /, ""));
      r.stack = `${m}\n    at x (${ORIGIN}/starter/downloads:1:1)`;
      expect(rejectionReport(r, ORIGIN), m).toBeNull();
    }
    // Our own errors that merely mention similar words still report.
    for (const m of ["TypeError: ethereumPrice is undefined", "TypeError: darkReaderMode is not a function", "TypeError: webkitish failed"]) {
      expect(shouldReportError(m, `${ORIGIN}/_astro/a.js`, ORIGIN), m).toBe(true);
    }
  });

  it("reports an uncaught rejection only when its stack points at this site", () => {
    const ours = new TypeError("boom");
    ours.stack = `TypeError: boom\n    at buy (${ORIGIN}/_astro/Buy.abc.js:12:34)`;
    expect(rejectionReport(ours, ORIGIN)).toEqual({
      kind: "rejection",
      message: "TypeError: boom",
      source: `${ORIGIN}/_astro/Buy.abc.js`,
      line: 12,
      col: 34,
    });
    const theirs = new Error("pixel");
    theirs.stack = "Error: pixel\n    at f (https://connect.facebook.net/fbevents.js:1:1)";
    expect(rejectionReport(theirs, ORIGIN)).toBeNull();
    expect(rejectionReport("a string reason", ORIGIN)).toBeNull();
    const aborted = new DOMException("aborted", "AbortError");
    expect(rejectionReport(aborted, ORIGIN)).toBeNull();
  });

  it("counts 500 and up as a failure; the forms' expected refusals are not", () => {
    for (const s of [500, 502, 503, 504]) expect(isFunctionFailure(s)).toBe(true);
    for (const s of [200, 400, 401, 404, 409, 422, 429]) expect(isFunctionFailure(s)).toBe(false);
  });
});

describe("installClientErrorBeacon", () => {
  let native: ReturnType<typeof vi.fn>;
  const original = window.fetch;

  const reports = () =>
    native.mock.calls
      .filter(([url]) => String(url).endsWith("/rest/v1/rpc/record_client_error"))
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

  beforeEach(() => {
    __resetClientErrorBeaconForTests();
    native = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/functions/v1/create-checkout")) return new Response("{}", { status: 503 });
      if (url.includes("/functions/v1/resend-waitlist")) return new Response('{"error":"Please check your email"}', { status: 400 });
      if (url.includes("/functions/v1/starter-download")) throw new TypeError("Failed to fetch");
      return new Response("ok", { status: 200 });
    });
    window.fetch = native as unknown as typeof window.fetch;
    installClientErrorBeacon({ supabaseUrl: SB, key: "sb_publishable_test" });
  });

  afterEach(() => {
    window.fetch = original;
  });

  it("reports a function that answered 503 and hands the response back unchanged", async () => {
    const res = await window.fetch(`${SB}/functions/v1/create-checkout`, { method: "POST" });
    expect(res.status).toBe(503);
    const r = reports();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ p_kind: "function", p_fn: "create-checkout", p_status: 503, p_message: "create-checkout answered 503" });
    expect(r[0].p_path).toBe(window.location.pathname);
    const sent = native.mock.calls.find(([u]) => String(u).endsWith("record_client_error"))!;
    expect((sent[1] as RequestInit).credentials).toBe("omit");
    expect((sent[1] as RequestInit).keepalive).toBe(true);
  });

  it("does not report an expected refusal or anything that is not our function", async () => {
    const refused = await window.fetch(`${SB}/functions/v1/resend-waitlist`, { method: "POST" });
    expect(refused.status).toBe(400);
    await window.fetch("https://www.google-analytics.com/g/collect");
    await window.fetch(`${SB}/rest/v1/rpc/record_page_view`, { method: "POST" });
    expect(reports()).toHaveLength(0);
  });

  it("reports a function call that never connected (after the leave grace), and still throws to the caller", async () => {
    vi.useFakeTimers();
    try {
      await expect(window.fetch(`${SB}/functions/v1/starter-download`)).rejects.toThrow("Failed to fetch");
      expect(reports()).toHaveLength(0); // not yet: she may be leaving the page
      await vi.advanceTimersByTimeAsync(LEAVE_GRACE_MS);
      expect(reports()[0]).toMatchObject({ p_kind: "function", p_fn: "starter-download", p_status: 0, p_message: "starter-download could not be reached" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a delayed report keeps the page it failed on; after a back/forward-cache return the page reports again", async () => {
    vi.useFakeTimers();
    try {
      const start = window.location.pathname;
      await expect(window.fetch(`${SB}/functions/v1/starter-download`)).rejects.toThrow("Failed to fetch");
      window.history.pushState({}, "", "/somewhere-else"); // an in-app move during the wait
      await vi.advanceTimersByTimeAsync(LEAVE_GRACE_MS);
      expect(reports()[0].p_path).toBe(start);
      window.history.pushState({}, "", start);
      window.dispatchEvent(new Event("pagehide"));
      const back = new Event("pageshow") as Event & { persisted?: boolean };
      Object.defineProperty(back, "persisted", { value: true });
      window.dispatchEvent(back);
      await expect(window.fetch(`${SB}/functions/v1/create-checkout`, { method: "POST" })).resolves.toBeTruthy(); // 503 path still reports
      expect(reports().some((r) => r.p_fn === "create-checkout")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does NOT report a call cancelled because she left the page (pagehide within the grace, 2026-12-18)", async () => {
    vi.useFakeTimers();
    try {
      await expect(window.fetch(`${SB}/functions/v1/starter-download`)).rejects.toThrow("Failed to fetch");
      window.dispatchEvent(new Event("pagehide")); // the link she tapped: pagehide comes after the cancelled call
      await vi.advanceTimersByTimeAsync(LEAVE_GRACE_MS * 2);
      expect(reports()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports this site's script error with its file path but no query string", () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "TypeError: qty is undefined", filename: `${ORIGIN}/_astro/Buy.abc.js?v=1`, lineno: 7, colno: 3 }));
    window.dispatchEvent(new ErrorEvent("error", { message: "TypeError: x", filename: "https://s.pinimg.com/ct/core.js" }));
    const r = reports();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ p_kind: "error", p_message: "TypeError: qty is undefined", p_source: "/_astro/Buy.abc.js", p_line: 7, p_col: 3 });
  });

  it("sends the same error once and at most 5 reports from a page", async () => {
    for (let i = 0; i < 3; i++) await window.fetch(`${SB}/functions/v1/create-checkout`, { method: "POST" });
    expect(reports()).toHaveLength(1);
    for (let i = 0; i < 10; i++) {
      window.dispatchEvent(new ErrorEvent("error", { message: `TypeError: n${i}`, filename: `${ORIGIN}/_astro/a.js` }));
    }
    expect(reports()).toHaveLength(5);
  });

  it("installs once: a second call does not wrap fetch twice", async () => {
    installClientErrorBeacon({ supabaseUrl: SB, key: "sb_publishable_test" });
    await window.fetch(`${SB}/functions/v1/create-checkout`, { method: "POST" });
    expect(reports()).toHaveLength(1);
    expect(native.mock.calls.filter(([u]) => String(u).includes("create-checkout"))).toHaveLength(1);
  });
});
