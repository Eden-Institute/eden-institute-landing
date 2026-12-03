// Wired pilot "step is open" emails (section 11, approved 2026-12-02 20:58 CT): copy word for word, 8 AM CT timing
// past her drip mornings, once-only planning, and the send-time skips.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildPilotStepEmail, decidePilotStep, firstMorningAtOrAfter, planPilotStepEmails, PILOT_STEP_EMAIL, PILOT_STEP_KINDS,
  sendMorning, type PilotStepKind,
} from "./wired-pilot-step-email.ts";
import { centralDay } from "./send-day-guard.ts";

const DB = { url: "https://db.example", key: "k" };
const FAM = "11111111-1111-1111-1111-111111111111";
const KID = "22222222-2222-2222-2222-222222222222";

// ── copy ────────────────────────────────────────────────────────────────────

/** Section 11 of the approved doc: each email's Subject, body paragraphs (Button: -> [button]), up to "Camila". */
async function approved(): Promise<Record<string, { subject: string; body: string[]; button: string }>> {
  const doc = (await Deno.readTextFile(new URL("../../../docs/wired-copy/Wired_Quiz_Pilot_Pieces.md", import.meta.url))).replace(/\r\n/g, "\n");
  const s11 = doc.slice(doc.indexOf("## 11. Automatic"));
  const out: Record<string, { subject: string; body: string[]; button: string }> = {};
  for (const [h, key] of [["### Survey 3 is open", "pilot_survey3_open"], ["### 30-day retake is open", "pilot_retake_open"]]) {
    const part = s11.slice(s11.indexOf(h) + h.length);
    const lines = part.slice(0, part.indexOf("\nCamila\n")).split("\n").map((l) => l.trim()).filter(Boolean);
    const subject = lines[0].replace(/^Subject: /, "");
    const rest = lines.slice(2); // past "Hi [First name],"
    const button = rest.find((l) => l.startsWith("Button: "))!.replace("Button: ", "");
    out[key] = { subject, button, body: rest.map((l) => (l.startsWith("Button: ") ? "[button]" : l)) };
  }
  return out;
}

Deno.test("copy: both emails are word for word the approved section 11", async () => {
  const a = await approved();
  for (const k of ["pilot_survey3_open", "pilot_retake_open"] as PilotStepKind[]) {
    assertEquals(PILOT_STEP_EMAIL[k].subject, a[k].subject);
    assertEquals(PILOT_STEP_EMAIL[k].button, a[k].button);
    assertEquals(PILOT_STEP_EMAIL[k].body, a[k].body);
  }
  assertEquals([...PILOT_STEP_KINDS].sort(), ["pilot_retake_open", "pilot_survey3_open"]);
});

Deno.test("email: her name, the nickname, her tester page button, pilot footer, unsubscribe, delete, tags", () => {
  const m = buildPilotStepEmail("pilot_retake_open", { firstName: "Miranda", nickname: "Aleeya", resultsToken: "tok.sig" });
  assertEquals(m.subject, "Time for Aleeya's 30-day retake");
  assertEquals(m.buttonUrl, "https://edeninstitute.health/wired/pilot?t=tok.sig");
  assertStringIncludes(m.html, "Hi Miranda,");
  assertStringIncludes(m.html, "It&#39;s been a month since you took the quiz for Aleeya.".replace("&#39;", "'"));
  assertStringIncludes(m.html, ">Start the retake</a>");
  // Her token link is left untagged (TOKEN_PARAMS), as in the other pilot emails; Eden links (delete) carry the tags.
  assertStringIncludes(m.html, 'href="https://edeninstitute.health/wired/pilot?t=tok.sig"');
  assertStringIncludes(m.html, "utm_campaign=wired_pilot");
  assertStringIncludes(m.html, "utm_content=pilot_retake_open");
  assertStringIncludes(m.html, "You're getting this because you're testing the Fearfully &amp; Wonderfully Wired quiz.");
  assertStringIncludes(m.html, 'href="{{UNSUB_URL}}"');
  assertStringIncludes(m.html, "Delete my quiz data");
  assertStringIncludes(m.html, "303 Holly Cir, Unit 3262, Clarksville, TN 37043");
  assert(!/\[[A-Za-z ]+\]/.test(m.html.replace(/\[button\]/g, "")), "no unfilled placeholder");
  assertStringIncludes(m.text, "Start the retake: https://edeninstitute.health/wired/pilot?t=tok.sig\n");
  assertStringIncludes(m.text, "Unsubscribe from these emails: {{UNSUB_URL}}");
  const s3 = buildPilotStepEmail("pilot_survey3_open", { firstName: null, nickname: "Jess", resultsToken: "a+b" });
  assertEquals(s3.subject, "Survey 3 is open");
  assertStringIncludes(s3.html, "Hi,");
  assertEquals(s3.buttonUrl, "https://edeninstitute.health/wired/pilot?t=a%2Bb");
  assertStringIncludes(s3.html, ">Answer Survey 3</a>");
});

// ── timing ──────────────────────────────────────────────────────────────────

Deno.test("timing: 8 AM CT on the first morning at or after the step opens", () => {
  // Miranda: Survey 2 11/30 7:38 PM CT -> Survey 3 opens Sat 12/12 7:38 PM CT -> Sun 12/13 8 AM CT (14:00Z).
  assertEquals(firstMorningAtOrAfter(new Date("2026-12-13T01:38:45Z")).toISOString(), "2026-12-13T14:00:00.000Z");
  // Opens before 8 AM: that same morning.
  assertEquals(firstMorningAtOrAfter(new Date("2026-12-30T13:52:36Z")).toISOString(), "2026-12-30T14:00:00.000Z");
  // Exactly 8 AM counts as "at".
  assertEquals(firstMorningAtOrAfter(new Date("2026-12-30T14:00:00Z")).toISOString(), "2026-12-30T14:00:00.000Z");
  // Summer (CDT): 8 AM CT = 13:00Z.
  assertEquals(firstMorningAtOrAfter(new Date("2027-06-10T18:00:00Z")).toISOString(), "2027-06-11T13:00:00.000Z");
});

Deno.test("timing: a morning that already has one of her drip emails moves to the next free morning", () => {
  // Miranda: her drip #6 is Sun 12/13 -> Mon 12/14. Annette: opens Sun 12/13 5:49 PM CT, drip #6 Mon 12/14 -> Tue 12/15.
  assertEquals(sendMorning(new Date("2026-12-13T01:38:45Z"), new Set(["2026-12-13"])).toISOString(), "2026-12-14T14:00:00.000Z");
  assertEquals(sendMorning(new Date("2026-12-13T23:49:38Z"), new Set(["2026-12-14"])).toISOString(), "2026-12-15T14:00:00.000Z");
  assertEquals(sendMorning(new Date("2026-12-13T23:49:38Z"), new Set(["2026-12-14", "2026-12-15"])).toISOString(), "2026-12-16T14:00:00.000Z");
  assertEquals(sendMorning(new Date("2026-12-13T23:49:38Z"), new Set()).toISOString(), "2026-12-14T14:00:00.000Z");
  assertEquals(centralDay(sendMorning(new Date("2026-12-13T23:49:38Z"), new Set(["2026-12-14"]))), "2026-12-15");
});

// ── planning + send-time decisions (fetch stubbed) ─────────────────────────

type Call = { url: string; method: string; body?: Record<string, unknown> };
interface World {
  progress?: Record<string, unknown>[]; selected?: boolean; queued?: { kind: string; child_id: string | null }[];
  drips?: (string | { at: string; position: number })[]; firstQuiz?: string | null; retakeDone?: boolean; insertStatus?: number; child?: boolean;
}
function install(w: World = {}): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = decodeURIComponent(String(input)); const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const j = (v: unknown, s = 200) => Promise.resolve(new Response(v === null ? null : JSON.stringify(v), { status: s }));
    const p = url.split("/rest/v1/")[1] ?? "";
    if (p.startsWith("wired_pilot_progress")) return j(w.progress ?? []);
    if (p.startsWith("wired_families")) return j([{ email: "Mom@Example.com", first_name: "Miranda" }]);
    if (p.startsWith("wired_pilot_applications")) return j([{ status: w.selected === false ? "declined" : "selected" }]);
    if (p.startsWith("wired_children")) return j(w.child === false ? [] : [{ nickname: "Aleeya" }]);
    if (p.startsWith("wired_email_queue") && method === "POST") return j(w.insertStatus === 409 ? { code: "23505" } : null, w.insertStatus ?? 201);
    if (p.startsWith("wired_email_queue") && p.includes("kind=in.(drip,july)")) return j((w.drips ?? []).map((d) => (typeof d === "string" ? { scheduled_for: d, kind: "drip", position: 5 } : { scheduled_for: d.at, kind: "drip", position: d.position })));
    if (p.startsWith("wired_email_queue")) return j(w.queued ?? []);
    if (p.startsWith("wired_sessions") && p.includes("is_pilot_retake=eq.true")) return j(w.retakeDone ? [{ id: "r" }] : []);
    if (p.startsWith("wired_sessions")) return j(w.firstQuiz === null ? [] : [{ id: "s", completed_at: w.firstQuiz ?? "2026-11-30T13:52:36Z" }]);
    return j([]);
  }) as typeof fetch;
  return calls;
}
const inserts = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.includes("/rest/v1/wired_email_queue")).map((c) => c.body!);

Deno.test("plan: Survey 3 once Survey 2 is done, at the first free morning after it opens", async () => {
  const calls = install({
    progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }],
    drips: ["2026-12-13T14:00:00Z", "2026-12-16T14:00:00Z"],
  });
  const r = await planPilotStepEmails(DB);
  assertEquals(r.queued, 1);
  assertEquals(inserts(calls), [{ family_id: FAM, child_id: KID, email: "Mom@Example.com", kind: "pilot_survey3_open", scheduled_for: "2026-12-14T14:00:00.000Z" }]);
});

Deno.test("plan: a sales drip a tester never gets (#4/#6/#10) does not move the email (Miranda Sun 12/13)", async () => {
  const calls = install({
    progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }],
    drips: [{ at: "2026-12-13T14:00:00Z", position: 6 }, { at: "2026-12-16T14:00:00Z", position: 7 }],
  });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).map((b) => b.scheduled_for), ["2026-12-13T14:00:00.000Z"]);
});

Deno.test("plan: nothing twice, nothing for a non-tester, a 409 from the once-only index is not an error", async () => {
  const prog = [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }];
  let calls = install({ progress: prog, queued: [{ kind: "pilot_survey3_open", child_id: KID }] });
  assertEquals((await planPilotStepEmails(DB)).queued, 0);
  assertEquals(inserts(calls).length, 0);
  calls = install({ progress: prog, selected: false });
  assertEquals((await planPilotStepEmails(DB)).families, 0);
  assertEquals(inserts(calls).length, 0);
  install({ progress: prog, insertStatus: 409 });
  assertEquals((await planPilotStepEmails(DB)).queued, 0);
});

Deno.test("plan: the retake waits for Survey 3, opens 30 days after her first quiz, once per child", async () => {
  // Survey 3 not done: only the Survey 3 email.
  let calls = install({ progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }], queued: [{ kind: "pilot_survey3_open", child_id: KID }] });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).length, 0);
  // Survey 3 done 12/14: retake opens 12/30 7:52 AM CT (30 days after 11/30 13:52Z) -> 12/30 8 AM; a drip she gets that morning -> 12/31.
  calls = install({
    progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: "2026-12-14T15:00:00Z", step4_at: null }],
    queued: [{ kind: "pilot_survey3_open", child_id: KID }], drips: ["2026-12-30T14:00:00Z"],
  });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).map((b) => [b.kind, b.scheduled_for]), [["pilot_retake_open", "2026-12-31T14:00:00.000Z"]]);
  // Survey 3 done AFTER the 30 days: opens when Survey 3 is done.
  calls = install({ progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: "2027-01-05T20:00:00Z", step4_at: null }], queued: [{ kind: "pilot_survey3_open", child_id: KID }] });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).map((b) => b.scheduled_for), ["2027-01-06T14:00:00.000Z"]);
  // Already queued for this child, or the retake already done: nothing.
  calls = install({ progress: [{ family_id: FAM, child_id: KID, step2_at: "x", step3_at: "2026-12-14T15:00:00Z", step4_at: null }], queued: [{ kind: "pilot_survey3_open", child_id: KID }, { kind: "pilot_retake_open", child_id: KID }] });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).length, 0);
  calls = install({ progress: [{ family_id: FAM, child_id: KID, step2_at: "x", step3_at: "2026-12-14T15:00:00Z", step4_at: null }], queued: [{ kind: "pilot_survey3_open", child_id: KID }], retakeDone: true });
  await planPilotStepEmails(DB);
  assertEquals(inserts(calls).length, 0);
});

Deno.test("plan: dry run queues nothing", async () => {
  const calls = install({ progress: [{ family_id: FAM, child_id: KID, step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }] });
  const r = await planPilotStepEmails(DB, { dryRun: true });
  assertEquals(inserts(calls).length, 0);
  assertEquals((r.details as { scheduled_for: string }[])[0].scheduled_for, "2026-12-13T14:00:00.000Z");
});

const row = (kind: string) => ({ id: "q1", family_id: FAM, email: "mom@example.com", child_id: KID, kind, retry_count: 0, created_at: "2026-12-03T00:00:00Z" });

Deno.test("send-time: Survey 3 sends while it is her next step and open; skips once done; waits if not open", async () => {
  const now = new Date("2026-12-14T14:00:00Z");
  install({ progress: [{ family_id: FAM, child_id: KID, step1_at: "a", step2_at: "2026-12-01T01:38:45Z", step3_at: null, step4_at: null }] });
  assertEquals(await decidePilotStep(DB, row("pilot_survey3_open"), now), { send: { firstName: "Miranda", nickname: "Aleeya" } });
  install({ progress: [{ family_id: FAM, child_id: KID, step1_at: "a", step2_at: "b", step3_at: "2026-12-13T20:00:00Z", step4_at: null }] });
  assertEquals(await decidePilotStep(DB, row("pilot_survey3_open"), now), { skip: "step_done" });
  install({ progress: [{ family_id: FAM, child_id: KID, step1_at: "a", step2_at: "2026-12-10T01:38:45Z", step3_at: null, step4_at: null }] });
  assertEquals(await decidePilotStep(DB, row("pilot_survey3_open"), now), { later: new Date("2026-12-22T14:00:00Z") });
  install({ selected: false, progress: [{ family_id: FAM, child_id: KID, step1_at: "a", step2_at: "b", step3_at: null, step4_at: null }] });
  assertEquals(await decidePilotStep(DB, row("pilot_survey3_open"), now), { skip: "not_a_tester" });
  install({ child: false });
  assertEquals(await decidePilotStep(DB, row("pilot_survey3_open"), now), { skip: "child_removed" });
});

Deno.test("send-time: the retake sends when due and not done; skips once retaken or finished", async () => {
  const now = new Date("2026-12-31T14:00:00Z");
  const prog = { family_id: FAM, child_id: KID, step1_at: "a", step2_at: "b", step3_at: "2026-12-14T15:00:00Z", step4_at: null };
  install({ progress: [prog] });
  assertEquals(await decidePilotStep(DB, row("pilot_retake_open"), now), { send: { firstName: "Miranda", nickname: "Aleeya" } });
  install({ progress: [prog], retakeDone: true });
  assertEquals(await decidePilotStep(DB, row("pilot_retake_open"), now), { skip: "step_done" });
  install({ progress: [{ ...prog, step4_at: "2027-01-02T00:00:00Z" }] });
  assertEquals(await decidePilotStep(DB, row("pilot_retake_open"), now), { skip: "step_done" });
});
