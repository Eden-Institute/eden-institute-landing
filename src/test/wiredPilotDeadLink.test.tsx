// /wired/pilot, 2026-12-22: a browser holding a results link for a DELETED family saw "This page isn't open yet."
// (wired-pilot answers 404 not_found for it). It matters more since /wired sends everyone here while the quiz is dark.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { RESULTS_KEY } from "../../web/lib/wiredApi";

const NOT_OPEN = "This page isn't open yet.";
/** `linked` answers a status call that carries a link, `bare` one without. */
function serve(linked: [number, unknown], bare: [number, unknown]) {
  const f = vi.fn((_u: string, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body ?? "{}")) as { token?: string };
    const [status, body] = b.token ? linked : bare;
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/wired/pilot"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a saved link for a deleted family", () => {
  it("the page is open: the link is forgotten and she gets the application", async () => {
    localStorage.setItem(RESULTS_KEY, "DEAD");
    serve([404, { error: "not_found" }], [401, { error: "invalid_or_expired_link" }]);
    render(<WiredPilot />);
    expect(await screen.findByText("Apply to be a tester")).toBeTruthy();
    expect(screen.queryByText(NOT_OPEN)).toBeNull();
    expect(localStorage.getItem(RESULTS_KEY)).toBeNull();
  });
  it("the page is closed (either 404 answer): still 'not open yet', and her link is kept", async () => {
    for (const error of ["not_found", "pilot_closed"]) {
      localStorage.setItem(RESULTS_KEY, "HERS");
      serve([404, { error }], [404, { error }]);
      render(<WiredPilot />);
      expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
      expect(localStorage.getItem(RESULTS_KEY)).toBe("HERS");
      cleanup();
    }
  });
  it("a passing error is not a deleted family: her link is kept", async () => {
    for (const [linked, bare] of [
      [[404, "gateway"], [401, { error: "invalid_or_expired_link" }]],
      [[404, { error: "not_found" }], [500, {}]],
    ] as [[number, unknown], [number, unknown]][]) {
      localStorage.setItem(RESULTS_KEY, "HERS");
      serve(linked, bare);
      render(<WiredPilot />);
      expect(await screen.findByText("Apply to be a tester")).toBeTruthy();
      expect(localStorage.getItem(RESULTS_KEY)).toBe("HERS");
      cleanup();
    }
  });
  it("a link that is only old (401) keeps working as before: the application, one call, link kept", async () => {
    localStorage.setItem(RESULTS_KEY, "OLD");
    const f = serve([401, { error: "invalid_or_expired_link" }], [500, {}]);
    render(<WiredPilot />);
    expect(await screen.findByText("Apply to be a tester")).toBeTruthy();
    expect(f).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(RESULTS_KEY)).toBe("OLD");
  });
});
