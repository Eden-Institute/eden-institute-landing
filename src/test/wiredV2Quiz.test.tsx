// Wired quiz v2 (2026-12-09, Wired_Quiz_v2_Redesign.md "Build spec for Lane 2"): on a v2 bank each moment takes two
// taps (MOST, then LEAST), the tie-breaker and the portrait step come from wired-next after the ranking, and the submit
// carries {most, least} per moment, the tie answers, the portrait pick and started_at. A v1 bank is unchanged.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredQuiz from "../../web/components/islands/WiredQuiz";
import { FAMILY_QUESTIONS, RANKING, RESULTS, SCREENS } from "../../web/lib/wiredCopy";
import { V2 } from "../../web/lib/wiredCopyV2";

const BANK = {
  version: "g35-v2", answering: "most_least", instructions: "Tap the one MOST like your child, then LEAST.", frequency_stem: "How often does your child...",
  scale: { points: 5, labels: ["Rarely", "Sometimes", "Often", "Very often", "Constantly"] },
  scenarios: [{ id: "g35-s01", prompt: "On a free afternoon...", options: [{ id: "g35-s01-a", text: "Builds something" }, { id: "g35-s01-b", text: "Reads" }, { id: "g35-s01-c", text: "Sings" }] }],
  frequency: [{ id: "g35-f01", text: "ask why" }],
};
const TIE = { step: "tiebreak", n: 1, of: 1, question: { id: "tb1", prompt: "Would {name} rather...?", options: [{ id: "g35w-r2a", text: "build a fort" }, { id: "g35w-r3c", text: "ask a big question about God" }] } };
const PORTRAIT = { step: "portrait", prompt: "Which one sounds most like {name}?", options: [
  { id: "p-t9", text: "Your child thinks with their hands." }, { id: "p-n1", text: "Your child asks the big questions.", reveal: { name: "Seeker", line: "Like young Samuel, they want to know and listen." } },
  { id: "p-a2", text: "Your child sees the world in pictures." }, { id: "blend", text: "A blend of two of these" }, { id: "none", text: "None of these really" },
] };

const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
function stubServer(bank: unknown = BANK) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("wired-bank")) return ok(bank);
    if (u.includes("wired-next")) {
      const b = JSON.parse(String(init?.body));
      return ok(b.answers.tiebreak?.tb1 ? PORTRAIT : TIE);
    }
    if (u.includes("wired-submit")) return ok({ error: "queued" }, 502);
    return ok({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/wired"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function toMoments() {
  render(<WiredQuiz />);
  fireEvent.click(await screen.findByText(SCREENS.welcomeButton));
  fireEvent.change(screen.getByLabelText(SCREENS.nicknameLabel), { target: { value: "Lily" } });
  fireEvent.change(screen.getByLabelText(SCREENS.gradeLabel), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: SCREENS.next }));
  await screen.findByText("On a free afternoon...");
}
async function familyAndRanking() {
  fireEvent.click(await screen.findByRole("button", { name: "Often" }));
  for (const q of FAMILY_QUESTIONS) {
    await screen.findByText(q.question);
    fireEvent.click(screen.getByRole("button", { name: q.options[0][1] }));
  }
  fireEvent.click(await screen.findByText(RANKING.skip));
}
async function submitted(fetchMock: ReturnType<typeof stubServer>) {
  fireEvent.change(await screen.findByLabelText(RESULTS.emailLabel), { target: { value: "mom@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: RESULTS.emailButton }));
  await screen.findByText(RESULTS.savingFailed);
  const call = fetchMock.mock.calls.find(([u]) => String(u).includes("wired-submit"));
  return JSON.parse(String((call![1] as RequestInit).body));
}

describe("Wired quiz v2", () => {
  it("two taps per moment: MOST ('Change my first pick' takes it back), then LEAST", async () => {
    stubServer();
    await toMoments();
    expect(screen.getByText("Tap the one MOST like Lily.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Builds something" }));
    expect(screen.getByText("Now tap the one LEAST like Lily.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Builds something/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Builds something/ }));
    expect(screen.getByText("Now tap the one LEAST like Lily.")).toBeTruthy(); // 2026-12-12: never un-picks by itself
    fireEvent.click(screen.getByRole("button", { name: "Change my first pick" }));
    expect(screen.getByText("Tap the one MOST like Lily.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reads" }));
    fireEvent.click(screen.getByRole("button", { name: "Sings" }));
    expect(await screen.findByText("ask why")).toBeTruthy();
  });

  it("after the ranking: the tie-breaker, then the portrait step; the submit carries everything + started_at", async () => {
    const fetchMock = stubServer();
    const before = Date.now();
    await toMoments();
    fireEvent.click(screen.getByRole("button", { name: "Builds something" }));
    fireEvent.click(screen.getByRole("button", { name: "Sings" }));
    await familyAndRanking();
    expect(await screen.findByText("Would Lily rather...?")).toBeTruthy();
    expect(screen.getByText(V2.tiebreakIntro)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ask a big question about God" }));
    expect(await screen.findByText("Which one sounds most like Lily?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Your child asks the big questions." }));
    // Her tap reveals the wiring's name and the held-back Bible line, then Next.
    expect(await screen.findByRole("heading", { name: "Seeker" })).toBeTruthy();
    expect(screen.getByText("Like young Samuel, they want to know and listen.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: V2.next }));
    const body = await submitted(fetchMock);
    expect(body.bank_version).toBe("g35-v2");
    expect(body.answers).toEqual({
      scenarios: { "g35-s01": { most: "g35-s01-a", least: "g35-s01-c" } },
      frequency: { "g35-f01": 3 },
      tiebreak: { tb1: "g35w-r3c" },
      portrait_pick: "p-n1",
    });
    expect(Date.parse(body.started_at)).toBeGreaterThanOrEqual(before - 1000);
    // wired-next never receives the nickname (no child data): it gets the bank version and answers only.
    for (const [u, init] of fetchMock.mock.calls) {
      if (String(u).includes("wired-next")) expect(String((init as RequestInit).body)).not.toContain("Lily");
    }
  });

  it("a v1 bank: one tap per moment, no v2 steps, started_at still sent", async () => {
    const v1 = { ...BANK, version: "g35-v1", answering: undefined };
    const fetchMock = stubServer(v1);
    await toMoments();
    expect(screen.queryByText("Tap the one MOST like Lily.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reads" }));
    await familyAndRanking();
    const body = await submitted(fetchMock);
    expect(body.answers).toEqual({ scenarios: { "g35-s01": "g35-s01-b" }, frequency: { "g35-f01": 3 } });
    expect(typeof body.started_at).toBe("string");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("wired-next"))).toBe(false);
  });
});
