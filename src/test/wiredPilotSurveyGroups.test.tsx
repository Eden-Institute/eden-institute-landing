// Survey answer buttons for screen readers (L2 2026-12-19, review nit on #982): each set of answer buttons is a group
// named by its question, and each button says whether it is picked (before: bare buttons; "picked" was only a
// background colour). No visible change and no change to what is sent.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { RESULTS_KEY } from "../../web/lib/wiredApi";

function serve(next: string) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const b = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (String(url).includes("wired-pilot")) {
      if (b.action === "survey") { sent.push(b); return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 })); }
      return Promise.resolve(new Response(JSON.stringify({ selected: true, next, child: { id: "11111111-1111-4111-8111-111111111111", nickname: "Lily", grade: 1 } }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ children: [{ top3: ["maker", "designer", "cultivator"] }] }), { status: 200 }));
  }));
  return sent;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem(RESULTS_KEY, "fam-token"); window.history.replaceState(null, "", "/wired/pilot"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("survey answer buttons are named groups with a picked state", () => {
  it("Survey 1: 7-point and choice questions are groups named by their question", async () => {
    serve("ux");
    render(<WiredPilot />);
    await screen.findByText("Survey 1");
    for (const name of ["This system's capabilities meet my requirements.", "This system is easy to use.", "How long did it feel?", "What did you use?"]) {
      expect(screen.getByRole("group", { name }), name).toBeTruthy();
    }
    const device = screen.getByRole("group", { name: "What did you use?" });
    expect(within(device).getAllByRole("button").map((b) => b.textContent)).toEqual(["Phone", "Tablet", "Computer"]);
  });

  it("Survey 2: one-pick answers say which is picked; the per-wiring and tick-any sets are groups too", async () => {
    const sent = serve("accuracy");
    render(<WiredPilot />);
    await screen.findByText("How useful were the curriculum matches?");
    const matches = screen.getByRole("group", { name: "How useful were the curriculum matches?" });
    const opts = within(matches).getAllByRole("button");
    expect(opts.every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    fireEvent.click(opts.find((b) => b.textContent === "Somewhat")!);
    expect(within(matches).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent)).toEqual(["Somewhat"]);

    // one group per top-3 wiring, named by its own line
    expect(screen.getByRole("group", { name: "Does Maker sound like Lily?" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Does Cultivator sound like Lily?" })).toBeTruthy();

    // the tick-any follow-up: a group, and each tick toggles its pressed state
    const why = screen.getByRole("group", { name: "What would have made the matches more useful? (tick any)" });
    const prep = within(why).getByRole("button", { name: "Less prep for me" });
    expect(prep.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(prep);
    expect(within(why).getByRole("button", { name: "Less prep for me" }).getAttribute("aria-pressed")).toBe("true");

    // what is sent is unchanged
    fireEvent.click(screen.getByText("Send"));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const a = sent[0].answers as Record<string, unknown>;
    expect(a.matches).toBe("Somewhat");
    expect(a.matches_why).toEqual(["Less prep for me"]);
  });
});
