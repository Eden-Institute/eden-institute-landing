// While the quiz is dark (every wired-* function answers 404 not_found), each /wired page says
// "This page isn't open yet." instead of a form, an error or a "no results" line (Camila 2026-11-20).
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));
vi.mock("../../web/lib/wiredGoToPilot", async (real) => ({ ...(await real<typeof import("../../web/lib/wiredGoToPilot")>()), goToPilot: vi.fn() }));

import WiredResults from "../../web/components/islands/WiredResults";
import WiredRater from "../../web/components/islands/WiredRater";
import WiredDelete from "../../web/components/islands/WiredDelete";
import WiredPilot from "../../web/components/islands/WiredPilot";
import WiredQuiz from "../../web/components/islands/WiredQuiz";
import { NOT_OPEN } from "../../web/components/islands/WiredNotOpen";
import { goToPilot, pilotUrl } from "../../web/lib/wiredGoToPilot";
import { SCREENS } from "../../web/lib/wiredCopy";

const dark = () => vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "not_found" }), { status: 404 })));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(goToPilot).mockClear();
  vi.stubGlobal("fetch", dark());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("dark quiz: every page says it is not open yet", () => {
  it("results with no results on this device", async () => {
    window.history.replaceState(null, "", "/wired/results");
    render(<WiredResults />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
  });
  it("results from an email link", async () => {
    window.history.replaceState(null, "", "/wired/results?t=abc.def");
    render(<WiredResults />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
  });
  it("teen page with no link code", async () => {
    window.history.replaceState(null, "", "/wired/teen");
    render(<WiredRater kind="teen" />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
  });
  it("observer page from an invite link", async () => {
    window.history.replaceState(null, "", "/wired/observer?c=abcdefghijabcdefghijabcdefghijabcdefghijabc");
    render(<WiredRater kind="observer" />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
  });
  it("delete page: no form while dark", async () => {
    window.history.replaceState(null, "", "/wired/delete");
    render(<WiredDelete />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
    expect(screen.queryByText("Email me the confirm link")).toBeNull();
  });
  it("pilot page and the July retake", async () => {
    window.history.replaceState(null, "", "/wired/pilot");
    render(<WiredPilot />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
    cleanup();
    window.history.replaceState(null, "", "/wired/retake");
    render(<WiredQuiz retake />);
    expect(await screen.findByText(NOT_OPEN)).toBeTruthy();
    expect(goToPilot).not.toHaveBeenCalled();
  });
  // Camila 2026-12-21, "Everyone on /wired": the tester sign-up, not a dead end (book QR scans included).
  it("the quiz page goes to the tester sign-up instead", async () => {
    window.history.replaceState(null, "", "/wired?utm_source=book");
    render(<WiredQuiz />);
    await waitFor(() => expect(goToPilot).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(NOT_OPEN)).toBeNull();
  });
  it("an open quiz never leaves the page", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ version: "k2-v1" }), { status: 200 }))));
    window.history.replaceState(null, "", "/wired");
    render(<WiredQuiz />);
    expect(await screen.findByText(SCREENS.welcomeButton)).toBeTruthy();
    expect(goToPilot).not.toHaveBeenCalled();
  });
  it("the sign-up address keeps the whole query string", () => {
    expect(pilotUrl("?utm_source=book&utm_campaign=unschooled_by_design&utm_content=qr")).toBe("/wired/pilot?utm_source=book&utm_campaign=unschooled_by_design&utm_content=qr");
    expect(pilotUrl("")).toBe("/wired/pilot");
  });
  // The real function (mocked above for the islands): the query string goes along, a private #pass does not.
  it("goToPilot replaces the page with the sign-up, tags kept, hash dropped", async () => {
    const real = await vi.importActual<typeof import("../../web/lib/wiredGoToPilot")>("../../web/lib/wiredGoToPilot");
    const replace = vi.fn();
    vi.stubGlobal("location", { search: "?utm_source=book&utm_content=qr", hash: "#pilot=SECRET", replace });
    real.goToPilot();
    expect(replace).toHaveBeenCalledWith("/wired/pilot?utm_source=book&utm_content=qr");
  });
});
