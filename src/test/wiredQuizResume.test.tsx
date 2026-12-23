// Mid-quiz exits (Camila 2026-12-18, NP chat, "Both fixes", words "Use as written"): the unfinished quiz is kept on
// her device (web/lib/wiredDraft.ts), and coming back to /wired offers "Welcome back! You were partway through
// [Nickname]'s quiz." with "Pick up where I left off" / "Start over". Why: a tester lost ~11 minutes of answers to a
// header link (client_errors 12/18 15:32 UTC). Never her email; never the July retake; cleared once the quiz is saved.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredQuiz from "../../web/components/islands/WiredQuiz";
import { RESULTS, RESUME, SCREENS } from "../../web/lib/wiredCopy";
import { clearDraft, DRAFT_KEY, DRAFT_MAX_AGE_DAYS, loadDraft, saveDraft } from "../../web/lib/wiredDraft";

const BANK = {
  version: "g35-v1", instructions: "Pick the one that sounds most like your child.", frequency_stem: "How often does your child...",
  scale: { points: 5, labels: ["Never", "Rarely", "Sometimes", "Often", "Always"] },
  scenarios: [
    { id: "s1", prompt: "On a free afternoon...", options: [{ id: "s1-a", text: "Builds something" }, { id: "s1-b", text: "Reads" }] },
    { id: "s2", prompt: "At the park...", options: [{ id: "s2-a", text: "Climbs" }, { id: "s2-b", text: "Watches" }] },
  ],
  frequency: [{ id: "f1", text: "ask why" }],
};

const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
function stubServer(bank = BANK) {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
    if (String(url).includes("wired-bank")) return ok(bank);
    // The real "stored for the replay" answer (wired-submit/index.ts): only this 502 clears the device copy.
    if (String(url).includes("wired-submit")) return ok({ error: "saved_for_later", saved: true }, 502);
    return ok({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/wired"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Welcome -> child (Lily, grade 4) -> answer the FIRST moment, then "leave" (unmount). */
async function answerOneThenLeave() {
  const view = render(<WiredQuiz />);
  fireEvent.click(await screen.findByText(SCREENS.welcomeButton));
  fireEvent.change(screen.getByLabelText(SCREENS.nicknameLabel), { target: { value: "Lily" } });
  fireEvent.change(screen.getByLabelText(SCREENS.gradeLabel), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: SCREENS.next }));
  fireEvent.click(await screen.findByRole("button", { name: "Builds something" }));
  await screen.findByText("At the park...");
  view.unmount();
}

describe("the draft on her device (wiredDraft)", () => {
  const base = { step: "frequency" as const, i: 0, nickname: "Lily", grade: 4, plan_year: null, bank_set: "g3_5", bank_version: "g35-v1",
    scenarios: { s1: "s1-a" }, frequency: {}, family: {}, ranking: [], skipped_ranking: false, started_at: null };

  it("round-trips, holds no email, and is dropped when too old or broken", () => {
    saveDraft(base, new Date("2026-12-18T15:00:00Z"));
    expect(loadDraft(new Date("2026-12-19T15:00:00Z"))?.nickname).toBe("Lily");
    expect(localStorage.getItem(DRAFT_KEY)).not.toMatch(/@/);
    expect(loadDraft(new Date(Date.parse("2026-12-18T15:00:00Z") + (DRAFT_MAX_AGE_DAYS + 1) * 86_400_000))).toBeNull();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull(); // the old one is removed
    localStorage.setItem(DRAFT_KEY, "{not json");
    expect(loadDraft()).toBeNull();
    saveDraft({ ...base, step: "email" });
    clearDraft();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});

describe("/wired: coming back to an unfinished quiz", () => {
  it("the approved words, word for word, in the approved snapshot", () => {
    expect(RESUME).toEqual({ line: "Welcome back! You were partway through [Nickname]'s quiz.", pickUp: "Pick up where I left off", startOver: "Start over" });
    const doc = readFileSync("docs/wired-copy/Wired_Quiz_Family_Map_And_Screens.md", "utf8");
    for (const w of Object.values(RESUME)) expect(doc).toContain(w);
  });

  it("Pick up where I left off: back on the next moment, her first answer kept, and it reaches the submit", async () => {
    const fetchMock = stubServer();
    await answerOneThenLeave();
    render(<WiredQuiz />);
    expect(await screen.findByText("Welcome back! You were partway through Lily's quiz.")).toBeTruthy();
    expect(screen.queryByText(SCREENS.welcomeButton)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: RESUME.pickUp }));
    expect(await screen.findByText("At the park...")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Climbs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Often" }));
    // family questions + ranking: skip through quickly
    const { FAMILY_QUESTIONS, RANKING } = await import("../../web/lib/wiredCopy");
    for (const q of FAMILY_QUESTIONS) { await screen.findByText(q.question); fireEvent.click(screen.getByRole("button", { name: q.options[0][1] })); }
    fireEvent.click(await screen.findByText(RANKING.skip));
    fireEvent.change(await screen.findByLabelText(RESULTS.emailLabel), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: RESULTS.emailButton }));
    await screen.findByText(RESULTS.savingFailed);
    const body = JSON.parse(String((fetchMock.mock.calls.find(([u]) => String(u).includes("wired-submit"))![1] as RequestInit).body));
    expect(body.answers.scenarios).toEqual({ s1: "s1-a", s2: "s2-a" });
    expect(body.child).toEqual({ nickname: "Lily", grade: 4 });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull(); // sent (502 = queued for the replay): the device copy goes
  });

  it("Start over: the welcome screen, and the kept answers are gone", async () => {
    stubServer();
    await answerOneThenLeave();
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.startOver }));
    expect(await screen.findByText(SCREENS.welcomeButton)).toBeTruthy();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("the question set changed since she started: pick up starts her over instead of mixing answers", async () => {
    stubServer();
    await answerOneThenLeave();
    cleanup(); vi.unstubAllGlobals();
    stubServer({ ...BANK, version: "g35-v2" });
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.pickUp }));
    expect(await screen.findByText(SCREENS.welcomeButton)).toBeTruthy();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("the device copy never holds her email or first name", async () => {
    stubServer();
    await answerOneThenLeave();
    const raw = localStorage.getItem(DRAFT_KEY)!;
    expect(raw).toContain("Lily");
    expect(raw).not.toMatch(/email|first_name|@/i);
  });
});

describe("review fixes (2026-12-18)", () => {
  const draftAt = (over: Record<string, unknown>) => localStorage.setItem(DRAFT_KEY, JSON.stringify({
    v: 1, saved_at: new Date().toISOString(), step: "family", i: 99, nickname: "Lily", grade: 4, plan_year: null, bank_set: "g3_5",
    bank_version: "g35-v1", scenarios: { s1: "s1-a", s2: "s2-a" }, frequency: { f1: 4 }, family: {}, ranking: [], skipped_ranking: false,
    started_at: new Date().toISOString(), ...over,
  }));

  it("a busy or failing question server keeps her answers and says so (only a changed set starts her over)", async () => {
    draftAt({});
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(String(url).includes("set=k2") ? BANK : { error: "busy" }), { status: String(url).includes("set=k2") ? 200 : 503 }))));
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.pickUp }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it("an out-of-range position is held inside the step (no crash)", async () => {
    draftAt({ step: "family", i: 99 });
    stubServer();
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.pickUp }));
    const { FAMILY_QUESTIONS } = await import("../../web/lib/wiredCopy");
    expect(await screen.findByText(FAMILY_QUESTIONS[0].question)).toBeTruthy();
  });

  it("a v2 draft saved at the email step goes back to the tie-breaker step (those answers are not kept)", async () => {
    draftAt({ step: "email", i: 0 });
    const v2 = { ...BANK, answering: "most_least" };
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => { calls.push(String(url)); return Promise.resolve(new Response(JSON.stringify(String(url).includes("wired-next") ? { step: "done" } : v2), { status: 200 })); }));
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.pickUp }));
    await vi.waitFor(() => expect(calls.some((u) => u.includes("wired-next"))).toBe(true)); // the v2 step ran again
  });

  it("a 502 that stored nothing (try_again) keeps her answers; only saved:true clears them", async () => {
    draftAt({ step: "email", i: 0 });
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(String(url).includes("wired-submit")
      ? new Response(JSON.stringify({ error: "try_again" }), { status: 502 })
      : new Response(JSON.stringify(BANK), { status: 200 }))));
    render(<WiredQuiz />);
    fireEvent.click(await screen.findByRole("button", { name: RESUME.pickUp }));
    fireEvent.change(await screen.findByLabelText(RESULTS.emailLabel), { target: { value: "mom@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: RESULTS.emailButton }));
    await screen.findByText(RESULTS.savingFailed);
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it("the July retake page never offers the resume, even with a draft on the device", async () => {
    draftAt({});
    stubServer();
    window.history.replaceState(null, "", "/wired/retake");
    render(<WiredQuiz retake />);
    expect(await screen.findByText(SCREENS.welcomeButton)).toBeTruthy();
    expect(screen.queryByText(RESUME.pickUp)).toBeNull();
  });

  it("14 days count from when she started, not from her last answer", () => {
    const started = new Date("2026-12-01T12:00:00Z");
    draftAt({ started_at: started.toISOString(), saved_at: new Date("2026-12-14T12:00:00Z").toISOString() });
    expect(loadDraft(new Date("2026-12-16T12:00:00Z"))).toBeNull(); // 15 days after start
  });
});

describe("/wired header while she answers", () => {
  it("/wired uses the logo-only header and keeps the footer; the layout's quiz header has no link or button", () => {
    const page = readFileSync("web/pages/wired/index.astro", "utf8");
    expect(page).toMatch(/quizHeader=\{true\}>/);
    const teen = readFileSync("web/pages/wired/teen.astro", "utf8"); // the teen's own side gets the same header (2026-12-22)
    expect(teen).toMatch(/quizHeader=\{true\}\s*>/);
    expect(teen).not.toContain("hideFooter");
    expect(page).not.toContain("hideFooter"); // the footer (privacy policy link) stays on a page that collects a child's answers
    const layout = readFileSync("web/layouts/MarketingLayout.astro", "utf8");
    const block = layout.slice(layout.indexOf("data-quiz-header"), layout.indexOf("</header>", layout.indexOf("data-quiz-header")));
    expect(block).toContain("The Eden Institute");
    expect(block).not.toMatch(/<a\s|<button/);
    for (const other of ["web/pages/wired/results.astro", "web/pages/wired/pilot.astro"]) {
      expect(readFileSync(other, "utf8"), other).not.toContain("quizHeader");
    }
  });
});
