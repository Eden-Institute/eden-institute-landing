// Write-in labels on screen (L2 2026-12-19, NP nit on live #973): the approved copy writes a write-in line as
// "Something else: ____" / "Yes, as: ____", where the underscores are the box on paper. On screen the text box sits
// right under the label, so the label shows without the underscores. The approved copy itself is unchanged.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { RESULTS_KEY } from "../../web/lib/wiredApi";
import { SURVEYS } from "../../web/lib/wiredPilotCopy";

function serve(next: string) {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (String(url).includes("wired-pilot")) {
      return Promise.resolve(new Response(JSON.stringify({ selected: true, next, child: { id: "11111111-1111-4111-8111-111111111111", nickname: "Lily", grade: 1 } }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ children: [{ top3: ["maker", "designer", "cultivator"] }] }), { status: 200 }));
  }));
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem(RESULTS_KEY, "fam-token"); window.history.replaceState(null, "", "/wired/pilot"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("survey write-in labels show without the paper underscores", () => {
  it("the approved copy still carries them, word for word", () => {
    expect(SURVEYS.family_map.questions.find((q) => q.key === "badge_name")!.label).toBe("Yes, as: ____");
    expect(SURVEYS.accuracy.questions.find((q) => q.key === "matches_why_other")!.label).toBe("Something else: ____");
  });

  it("Survey 3: 'Yes, as:' on screen, with its text box, and no underscores anywhere", async () => {
    serve("family_map");
    render(<WiredPilot />);
    await screen.findByText("Survey 3");
    expect(screen.getByText("Yes, as:")).toBeTruthy();
    expect(document.querySelector("#s-badge_name")).toBeTruthy();
    expect(document.body.textContent).not.toContain("____");
  });

  it("each typing box is named by its question for screen readers (2026-12-19)", async () => {
    serve("family_map");
    render(<WiredPilot />);
    await screen.findByText("Survey 3");
    expect(screen.getByRole("textbox", { name: "Yes, as:" })).toBe(document.querySelector("#s-badge_name"));
    expect(screen.getByRole("textbox", { name: "What was missing or confusing? (optional)" })).toBe(document.querySelector("#s-missing"));
    // every typing box on the page has a name
    for (const box of Array.from(document.querySelectorAll("textarea"))) {
      const id = box.getAttribute("aria-labelledby");
      expect(id && document.getElementById(id)?.textContent?.trim(), box.id).toBeTruthy();
    }
  });

  it("other labels are untouched (only a trailing run of underscores is removed)", async () => {
    serve("family_map");
    render(<WiredPilot />);
    await screen.findByText("Survey 3");
    expect(screen.getByText("What was missing or confusing? (optional)")).toBeTruthy();
    expect(screen.getByText("Optional: a sentence or two we could quote")).toBeTruthy();
  });
});
