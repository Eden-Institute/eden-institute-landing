// Survey 2 follow-up (APPROVED by Camila 2026-12-18 ~18:4x CT, NP chat, "Use as written"): "What would have made the
// matches more useful? (tick any)" shows ONLY after Not at all / A little / Somewhat on the matches question, is
// optional, and is not sent if she changes her matches answer to a higher one.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { SURVEYS } from "../../web/lib/wiredPilotCopy";

const WHY = "What would have made the matches more useful? (tick any)";

function serve() {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const b = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (String(url).includes("wired-pilot")) {
      if (b.action === "survey") { sent.push(b); return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 })); }
      return Promise.resolve(new Response(JSON.stringify({ selected: true, next: "accuracy", child: { id: "11111111-1111-4111-8111-111111111111", nickname: "Lily", grade: 1 } }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ children: [{ top3: ["maker", "designer", "cultivator"] }] }), { status: 200 }));
  }));
  return sent;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem(RESULTS_KEY, "fam-token"); window.history.replaceState(null, "", "/wired/pilot"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Survey 2: why the matches were not more useful", () => {
  it("the approved words, in the approved snapshot, word for word", () => {
    const q = SURVEYS.accuracy.questions.find((x) => x.key === "matches_why")!;
    expect(q.label).toBe(WHY);
    const doc = readFileSync("docs/wired-copy/Wired_Quiz_Pilot_Pieces.md", "utf8");
    expect(doc).toContain(`${WHY} ${(q as { options: string[] }).options.join(" / ")} / Something else: ____`);
  });

  it("hidden until a low answer; shows the boxes with her child's name; hides again on a higher answer", async () => {
    serve();
    render(<WiredPilot />);
    await screen.findByText("How useful were the curriculum matches?");
    expect(screen.queryByText(WHY)).toBeNull();
    const matchesBlock = screen.getByText("How useful were the curriculum matches?").parentElement!;
    fireEvent.click(Array.from(matchesBlock.querySelectorAll("button")).find((b) => b.textContent === "Somewhat")!);
    expect(screen.getByText(WHY)).toBeTruthy();
    expect(screen.getByText("Better for Lily's grade")).toBeTruthy();
    expect(screen.getByText("Something else:")).toBeTruthy(); // the approved "Something else: ____", underscores off on screen (12/19)
    fireEvent.click(Array.from(matchesBlock.querySelectorAll("button")).find((b) => b.textContent === "Very")!);
    expect(screen.queryByText(WHY)).toBeNull();
  });

  it("sends the ticked lines (as written) and her words; nothing of it once she moves to a higher answer", async () => {
    const sent = serve();
    render(<WiredPilot />);
    await screen.findByText("How useful were the curriculum matches?");
    const matchesBlock = screen.getByText("How useful were the curriculum matches?").parentElement!;
    const pick = (t: string) => fireEvent.click(Array.from(matchesBlock.querySelectorAll("button")).find((b) => b.textContent === t)!);
    pick("A little");
    fireEvent.click(screen.getByText("Better for Lily's grade"));
    fireEvent.click(screen.getByText("Less prep for me"));
    fireEvent.change(document.querySelector("#s-matches_why_other")!, { target: { value: "More Charlotte Mason picks" } });
    fireEvent.click(screen.getByText("Send"));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const a = sent[0].answers as Record<string, unknown>;
    expect(a.matches).toBe("A little");
    expect(a.matches_why).toEqual(["Better for [Nickname]'s grade", "Less prep for me"]);
    expect(a.matches_why_other).toBe("More Charlotte Mason picks");

    cleanup();
    const sent2 = serve();
    render(<WiredPilot />);
    await screen.findByText("How useful were the curriculum matches?");
    const block2 = screen.getByText("How useful were the curriculum matches?").parentElement!;
    const pick2 = (t: string) => fireEvent.click(Array.from(block2.querySelectorAll("button")).find((b) => b.textContent === t)!);
    pick2("Somewhat");
    fireEvent.click(screen.getByText("Closer to our budget"));
    fireEvent.change(document.querySelector("#s-matches_why_other")!, { target: { value: "typed, then changed her mind" } });
    pick2("Extremely");
    fireEvent.click(screen.getByText("Send"));
    await vi.waitFor(() => expect(sent2).toHaveLength(1));
    const b = sent2[0].answers as Record<string, unknown>;
    expect(b.matches).toBe("Extremely");
    expect("matches_why" in b).toBe(false);
    expect("matches_why_other" in b).toBe(false);
  });
});
