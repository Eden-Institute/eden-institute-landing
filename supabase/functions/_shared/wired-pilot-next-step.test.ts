// 2026-11-30: who gets em-1's tester version (pilotSurveyOneChild) and the approved words, word for word.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { pilotSurveyOneChild } from "./wired-email-drain.ts";
import { PILOT_NEXT_STEP, pilotPageUrl } from "./wired-pilot-next-step.ts";

const DB = { url: "https://db", key: "k" };
const FAM = "11111111-1111-4111-8111-111111111111";
const KID = "22222222-2222-4222-8222-222222222222";

function world(w: { status?: string; step1?: string | null; fail?: boolean }) {
  globalThis.fetch = ((input: string | URL) => {
    const url = String(input);
    if (w.fail) return Promise.resolve(new Response("boom", { status: 500 }));
    const j = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200 }));
    if (url.includes("wired_pilot_applications?")) return j(w.status ? [{ status: w.status }] : []);
    if (url.includes("wired_pilot_progress?")) return j(w.step1 === undefined ? [] : [{ family_id: FAM, child_id: KID, step1_at: w.step1, step2_at: null, step3_at: null, step4_at: null }]);
    // Lily was added first; the drain may be mailing about Ben. Oldest first, as the real query orders them.
    if (url.includes("wired_children?") && url.includes("order=created_at.asc") && url.includes("unlocked_via=not.is.null")) return j([{ id: KID, nickname: "Lily", grade: 4 }, { id: "33333333-3333-4333-8333-333333333333", nickname: "Ben", grade: 2 }]);
    return j([]);
  }) as typeof fetch;
}

Deno.test("a selected tester who has not done Survey 1 gets the tester em-1, naming her oldest-added child (the one Survey 1 unlocks)", async () => {
  world({ status: "selected" });
  assertEquals(await pilotSurveyOneChild(DB, "mom@example.com", FAM), "Lily");
});

Deno.test("a paying family (no application) or an applicant not selected gets the usual em-1", async () => {
  world({});
  assertEquals(await pilotSurveyOneChild(DB, "mom@example.com", FAM), null);
  world({ status: "applied" });
  assertEquals(await pilotSurveyOneChild(DB, "mom@example.com", FAM), null);
});

Deno.test("a tester past Survey 1 (e.g. a second child's quiz) gets the usual em-1", async () => {
  world({ status: "selected", step1: "2026-11-30T14:00:00Z" });
  assertEquals(await pilotSurveyOneChild(DB, "mom@example.com", FAM), null);
});

Deno.test("a failed check sends the usual em-1, never holds her results", async () => {
  world({ fail: true });
  assertEquals(await pilotSurveyOneChild(DB, "mom@example.com", FAM), null);
});

Deno.test("the approved words (Camila 2026-11-30 18:48 CT), word for word", () => {
  assertEquals(PILOT_NEXT_STEP.box, "Thank you for testing the quiz! Your next step is Survey 1, about 2 minutes. Finishing it unlocks [Nickname]'s Learner Blueprint.");
  assertEquals(PILOT_NEXT_STEP.button, "Answer Survey 1");
  assertEquals(PILOT_NEXT_STEP.emailLine, "Your next step as a tester is Survey 1, about 2 minutes. Finishing it unlocks [Nickname]'s Learner Blueprint:");
  assertEquals(PILOT_NEXT_STEP.footerSentence, "You're getting this because you're testing the Fearfully & Wonderfully Wired quiz.");
  assertEquals(pilotPageUrl("a.b"), "https://edeninstitute.health/wired/pilot?t=a.b");
});
