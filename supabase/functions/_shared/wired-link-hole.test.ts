// deno test --no-lock --allow-env --allow-net --allow-read supabase/functions/_shared/wired-link-hole.test.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole"). Drives the REAL wired-submit, wired-results and
// wired-matches handlers (Deno.serve captured, like wired-pilot-cover-runner.test.ts) against a fake PostgREST and a
// fake Resend, from "a browser with no saved link" (no x-wired-pass header) unless a case says otherwise.
//
// The four ways in, each must show no other child's name, grade or results:
//   1. a repeat quiz for a child already done: no link at all on screen; the family link goes by EMAIL only;
//   2. a quiz for a made-up NEW child under a known address: a one-child link that opens that child only;
//   3. someone uses the address before mom ever does: her real children never appear behind that link later;
//   4. her own questions (adult set) with only a typed address, or with a one-child link: refused.
// Unchanged: mom with her own family link on the device, and a tester with her pilot pass, get the family link.
// Also: a typed first name never overwrites hers; a one-child link cannot read or write another child (wired-matches,
// the W9 family endpoints) or the family's saved filters.
// Every case here FAILS on the code before this fix (which answered every save with the whole family's link).

import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DOMAINS, type Domain, type Scores } from "./wired-engine.ts";
import { signWiredToken, verifyWiredToken } from "./wired-token.ts";
import { grantCovers } from "./wired-link-scope.ts";
import { buildLinkEmail, LINK_EMAIL, sendResultsLinkEmail } from "./wired-link-email.ts";
import { familyChildRequest } from "./wired-family-auth.ts";

Deno.env.set("SUPABASE_URL", "https://db");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key-for-tests");
Deno.env.set("RESEND_API_KEY", "re_test");
Deno.env.set("WIRED_LINK_SECRET", "x".repeat(48));
Deno.env.set("WIRED_EMAIL_PEPPER", "p".repeat(40));
Deno.env.set("WIRED_ENABLED", "true");

type H = (req: Request) => Promise<Response>;
// Background work (2026-12-19, L2): on Supabase, wired-submit hands "email her the link" to EdgeRuntime.waitUntil, which
// keeps it running after the response. Here there is no EdgeRuntime, so that work used to float past the end of a test;
// under load its signing step outlived the fixed 30 ms wait and Deno failed two tests with "Leaks detected:
// crypto.subtle.sign never completed" (full-suite run 12/19, both pass alone). A stand-in waitUntil collects the work,
// and every test in this file waits for all of it before it ends. The live code is unchanged.
const background: Promise<unknown>[] = [];
(globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime = {
  waitUntil: (p) => { background.push(p); },
};
async function drainBackground(): Promise<void> {
  while (background.length) await Promise.allSettled(background.splice(0));
}
const denoTest = Deno.test;
(Deno as unknown as { test: (name: string, fn: () => Promise<void>) => void }).test = (name, fn) =>
  denoTest(name, async () => {
    try { await fn(); } finally { await drainBackground(); }
  });

let captured: H | null = null;
(Deno as unknown as { serve: unknown }).serve = (h: H) => { captured = h; return {}; };
await import("../wired-submit/index.ts");
const submitHandler = captured!;
await import("../wired-results/index.ts");
const resultsHandler = captured!;
await import("../wired-matches/index.ts");
const matchesHandler = captured!;

const FAM = "11111111-1111-4111-8111-111111111111";
const LILY = "22222222-2222-4222-8222-222222222221";
const BEN = "22222222-2222-4222-8222-222222222222";
const ZED = "22222222-2222-4222-8222-222222222229";
const APP = "33333333-3333-4333-8333-333333333333";
const MOM = "mom@example.com";
const scores = Object.fromEntries(DOMAINS.map((d, i) => [d, 90 - i * 8])) as Scores;
const TOP3 = DOMAINS.slice(0, 3) as Domain[];
const FA = { kids: "2", prep: "light", frustration: "time", approach: "charlotte_mason", budget: "100_300", esa: "no" };
const G35 = JSON.parse(Deno.readTextFileSync(new URL("./wired-banks/g35-v1.json", import.meta.url)));
const ADULT = JSON.parse(Deno.readTextFileSync(new URL("./wired-banks/adult-v1.json", import.meta.url)));
const g35Answers = {
  scenarios: Object.fromEntries(G35.scenarios.map((s: { id: string; options: { id: string }[] }) => [s.id, s.options[0].id])),
  frequency: Object.fromEntries(G35.frequency.map((f: { id: string }) => [f.id, 4])),
};
const adultAnswers = {
  scenarios: Object.fromEntries(ADULT.scenarios.map((s: { id: string }) => [s.id, `${s.id}-a`])),
  frequency: Object.fromEntries(ADULT.frequency.map((f: { id: string }) => [f.id, 3])),
  teaching: Object.fromEntries(ADULT.teaching_style.dimensions.flatMap((d: { items: { id: string }[] }) => d.items.map((i) => [i.id, 2]))),
};

interface Kid { id: string; nickname: string; grade: number; unlocked_via: string | null }
interface World {
  familyExists: boolean;         // a family already has MOM's address when the quiz is sent
  kids: Kid[];                   // the family's children (what wired-results will read)
  momDone?: string[];            // children whose mom quiz is already in this year
  rpc?: Record<string, unknown>; // what wired_submit answers
  tester?: boolean;              // a selected tester application APP for tester@example.com
  linkLog?: Map<string, string>; // email_oneoff_log rows (email -> sent_at), shared across calls when given
  quizRanking?: string[];        // the ranking she gave in the quiz (results snapshot)
  savedRanking?: string[];       // her saved family ranking (wired_family_prefs)
  resendStatus?: number;         // what Resend answers (default 200)
}
type Call = { url: string; path: string; method: string; headers: Record<string, string>; body?: any };

function world(w: World): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const path = decodeURIComponent(url.split("/rest/v1/")[1] ?? "");
    calls.push({ url, path, method, headers, body });
    const ok = (v: unknown, status = 200) => Promise.resolve(new Response(v === null ? null : JSON.stringify(v), { status }));
    if (url.startsWith("https://api.resend.com/")) return ok({ id: "resend-1" }, w.resendStatus ?? 200);
    if (url.includes("/functions/v1/")) return ok({});
    const kidById = (p: string) => w.kids.filter((k) => p.includes(`id=eq.${k.id}`));
    if (path.startsWith("rpc/checkout_rate_bump")) return ok(1);
    if (path.startsWith("rpc/email_send_blocked")) return ok(false);
    if (path.startsWith("rpc/wired_submit")) return ok(w.rpc ?? { status: "ok", family_id: FAM, child_id: ZED, unlocked: false });
    if (path.startsWith("wired_pilot_applications?")) return ok(w.tester ? [{ id: APP, email: "tester@example.com", status: "selected" }] : []);
    if (path.startsWith("wired_question_banks?version=eq.g35-v1")) return ok([{ bank: G35 }]);
    if (path.startsWith("wired_question_banks?version=eq.adult-v1")) return ok([{ bank: ADULT }]);
    if (path.startsWith("wired_families?email=eq.")) return ok(w.familyExists ? [{ id: FAM }] : []);
    if (path.startsWith("wired_families?id=eq.")) return ok([{ id: FAM, email: MOM, first_name: "Sarah" }]);
    if (path.startsWith("wired_children?id=eq.")) return ok(kidById(path).map((k) => ({ nickname: k.nickname, id: k.id, grade: k.grade, unlocked_via: k.unlocked_via })));
    if (path.startsWith("wired_children?") && path.includes("id=neq.")) {
      const not = path.split("id=neq.")[1].slice(0, 36);
      return ok(w.kids.filter((k) => k.id !== not).map((k) => ({ id: k.id })));
    }
    if (path.startsWith("wired_children?")) {
      const one = /&id=eq\.([0-9a-f-]{36})/.exec(path)?.[1];
      return ok(w.kids.filter((k) => !one || k.id === one));
    }
    if (path.startsWith("wired_sessions?") && path.includes("rater_role=neq.child_via_parent")) {
      const child = /child_id=eq\.([0-9a-f-]{36})/.exec(path)?.[1];
      return ok((w.momDone ?? []).includes(child ?? "") ? [{ id: "s-mom", rater_role: "mom", bank_version: "g35-v1", raw_answers: g35Answers }] : []);
    }
    if (path.startsWith("wired_sessions?") && path.includes("rater_role=eq.mom") && path.includes("select=id&")) {
      const child = /child_id=eq\.([0-9a-f-]{36})/.exec(path)?.[1];
      return ok((w.momDone ?? []).includes(child ?? "") ? [{ id: "s-mom" }] : []);
    }
    if (path.startsWith("wired_sessions?") && path.includes("rater_role=eq.mom")) return ok([{ family_answers: FA, engine_version: null, portrait_pick: null }]);
    if (path.startsWith("wired_sessions?")) return ok([{ rater_role: "mom", observer_id: null, scores, top3: TOP3 }]);
    if (path.startsWith("wired_results?")) return ok([{ quiz_year: 2026, blended_scores: scores, top3: TOP3, renaissance: false, matches_snapshot: w.quizRanking ? { ranking: w.quizRanking } : null }]);
    if (path.startsWith("wired_family_prefs?") && method === "GET") return ok(w.savedRanking ? [{ priority_ranking: w.savedRanking }] : []);
    if (path.startsWith("email_oneoff_log")) {
      const log = w.linkLog ??= new Map();
      const email = decodeURIComponent(/email=eq\.([^&]+)/.exec(path)?.[1] ?? body?.email ?? "");
      if (method === "PATCH" && path.includes("sent_at=lt.")) {
        const since = /sent_at=lt\.([^&]+)/.exec(path)![1];
        if (log.has(email) && log.get(email)! < since) { log.set(email, body.sent_at); return ok([{ email }]); }
        return ok([]);
      }
      if (method === "PATCH" && body?.sent_at) { log.set(email, body.sent_at); return ok(null, 204); }
      if (method === "POST") { if (log.has(body.email)) return ok([]); log.set(body.email, body.sent_at); return ok([body]); }
      return ok(null, 204);
    }
    if (method !== "GET") return ok(null, 201);
    return ok([]);
  }) as typeof fetch;
  return calls;
}

const quiz = (over: Record<string, unknown> = {}) => ({
  email: MOM, first_name: null, child: { nickname: "Lily", grade: 5 }, bank_version: "g35-v1", answers: g35Answers,
  family_answers: FA, ranking: null, attribution: {}, ...over,
});
const post = (h: H, fn: string, body: unknown, headers: Record<string, string> = {}) =>
  h(new Request(`https://fn/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }));
const settle = async () => { await new Promise((r) => setTimeout(r, 30)); await drainBackground(); };
const resendOf = (calls: Call[]) => calls.filter((c) => c.url.startsWith("https://api.resend.com/"));
const rpcOf = (calls: Call[]) => calls.filter((c) => c.path.startsWith("rpc/wired_submit"));
const familyLink = () => signWiredToken({ familyId: FAM, purpose: "results" });

/** What a browser holding `token` (and nothing else) can see on the results page. */
async function resultsSeenWith(w: World, token: string, childId?: string) {
  world(w);
  const res = await post(resultsHandler, "wired-results", { token, ...(childId ? { child_id: childId } : {}) });
  return { status: res.status, text: await res.text() };
}
const LILY_KID: Kid = { id: LILY, nickname: "Lily", grade: 5, unlocked_via: "free" };
const BEN_KID: Kid = { id: BEN, nickname: "Benjamin", grade: 9, unlocked_via: "free" };
const ZED_KID: Kid = { id: ZED, nickname: "Zed", grade: 5, unlocked_via: null };

Deno.test("way 1: a repeat quiz for a child already done, from a browser with no saved link: no link on screen, the link is EMAILED to her", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID], momDone: [LILY] };
  const calls = world(w);
  const res = await post(submitHandler, "wired-submit", quiz());
  const text = await res.text();
  await settle();
  assertEquals(res.status, 409);
  assertEquals(JSON.parse(text), { status: "already_completed", emailed: true, this_year: true });
  for (const secret of [LILY, BEN, "Benjamin", "Sarah", "token"]) assert(!text.includes(secret), `the reply leaks ${secret}`);
  assertEquals(rpcOf(calls).length, 0, "a repeat quiz writes nothing");
  // the family link went to the family's OWN address (at most once a day, see the email test below)
  const mail = resendOf(calls);
  assertEquals(mail.length, 1);
  assertEquals(mail[0].body.to, [MOM]);
  assertStringIncludes(mail[0].headers["Idempotency-Key"], `wired-results-link-${FAM}-`);
  assertEquals(mail[0].body.subject, "Your private link to Lily's results");
  const link = /\/wired\/results\?t=([^&"]+)/.exec(mail[0].body.text)![1];
  const grant = await verifyWiredToken(decodeURIComponent(link), "results");
  assertEquals([grant?.familyId, grant?.childId], [FAM, undefined], "the emailed link is the family link");
});

Deno.test("way 2: a made-up NEW child under a known address gets a one-child link; it shows that child only", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID], rpc: { status: "ok", family_id: FAM, child_id: ZED, unlocked: false } };
  const after: World = { ...w, kids: [LILY_KID, BEN_KID, ZED_KID] }; // Zed is on file once saved
  const calls = world(w);
  const res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Zed", grade: 5 }, first_name: "Mallory" }));
  const out = await res.json();
  assertEquals(res.status, 200);
  const grant = await verifyWiredToken(out.token, "results");
  assertEquals([grant?.familyId, grant?.childId], [FAM, ZED], "a one-child link, never the family's");
  assertEquals(rpcOf(calls)[0].body.p.first_name, null, "a first name typed with her address never overwrites hers");
  // what that browser can now open
  const seen = await resultsSeenWith(after, out.token);
  assertEquals(seen.status, 200);
  const body = JSON.parse(seen.text);
  assertEquals(body.children.map((c: { child_id: string }) => c.child_id), [ZED]);
  assertEquals([body.first_name, body.family_map_upgrade, body.has_family_map, body.own_questions_answered], [null, null, false, false]);
  assertEquals([body.link_scope, body.more_children], ["child", true]);
  for (const secret of [LILY, BEN, "Lily", "Benjamin", "Sarah"]) assert(!seen.text.includes(secret), `the results leak ${secret}`);
  // asking for another child with that link: nothing
  for (const other of [LILY, BEN]) assertEquals((await resultsSeenWith(after, out.token, other)).status, 404);
});

Deno.test("way 3: using her address before she ever does: her real children never appear behind that link later", async () => {
  const first: World = { familyExists: false, kids: [], rpc: { status: "ok", family_id: FAM, child_id: ZED, unlocked: true } };
  world(first);
  const res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Zed", grade: 5 }, first_name: "Mallory" }));
  const out = await res.json();
  assertEquals(res.status, 200);
  assertEquals((await verifyWiredToken(out.token, "results"))?.childId, ZED);
  // later: mom takes the quiz for Lily and Ben under the same family
  const later: World = { familyExists: true, kids: [{ ...ZED_KID, unlocked_via: "free" }, LILY_KID, BEN_KID] };
  const seen = await resultsSeenWith(later, out.token);
  const body = JSON.parse(seen.text);
  assertEquals(body.children.map((c: { nickname: string }) => c.nickname), ["Zed"]);
  for (const secret of [LILY, BEN, "Lily", "Benjamin", "Sarah"]) assert(!seen.text.includes(secret), `the results leak ${secret}`);
});

Deno.test("way 4: her own questions with only a typed address, or with a one-child link, are refused and write nothing", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID], rpc: { status: "ok", family_id: FAM, session_id: "s" } };
  const adult = { email: MOM, set: "adult", bank_version: "adult-v1", answers: adultAnswers };
  let calls = world(w);
  let res = await post(submitHandler, "wired-submit", adult);
  assertEquals([res.status, (await res.json()).error], [401, "own_link_required"]);
  assertEquals(rpcOf(calls).length, 0);
  calls = world(w);
  const oneChild = await signWiredToken({ familyId: FAM, purpose: "results", childId: LILY });
  res = await post(submitHandler, "wired-submit", { set: "adult", token: oneChild, bank_version: "adult-v1", answers: adultAnswers });
  assertEquals(res.status, 401);
  assertEquals(rpcOf(calls).length, 0);
  // unchanged: with HER family link (what the results page sends) it is saved and she keeps the family link
  calls = world(w);
  res = await post(submitHandler, "wired-submit", { set: "adult", token: await familyLink(), bank_version: "adult-v1", answers: adultAnswers });
  const out = await res.json();
  assertEquals(res.status, 200);
  assertEquals(rpcOf(calls).length, 1);
  assertEquals((await verifyWiredToken(out.token, "results"))?.childId, undefined);
});

Deno.test("unchanged: mom with her own family link saved on this device gets the family link, and keeps her first name", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID, ZED_KID], momDone: [LILY], rpc: { status: "ok", family_id: FAM, child_id: ZED, unlocked: false } };
  const pass = { "x-wired-pass": await familyLink() };
  let calls = world(w);
  let res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Zed", grade: 5 }, first_name: "Sarah" }), pass);
  let out = await res.json();
  assertEquals(res.status, 200);
  assertEquals((await verifyWiredToken(out.token, "results"))?.childId, undefined);
  assertEquals(rpcOf(calls)[0].body.p.first_name, "Sarah");
  calls = world(w);
  res = await post(submitHandler, "wired-submit", quiz(), pass);
  out = await res.json();
  assertEquals(res.status, 409);
  assertEquals((await verifyWiredToken(out.token, "results"))?.familyId, FAM);
  await settle();
  assertEquals(resendOf(calls).length, 0, "no email when she already holds her link");
  // a one-child link on the device is NOT her own family link
  calls = world(w);
  res = await post(submitHandler, "wired-submit", quiz(), { "x-wired-pass": await signWiredToken({ familyId: FAM, purpose: "results", childId: ZED }) });
  out = await res.json();
  assertEquals([res.status, out.token], [409, undefined]);
});

Deno.test("unchanged: a tester in through her pilot pass (quiz dark) gets the family link", async () => {
  Deno.env.delete("WIRED_ENABLED");
  Deno.env.set("WIRED_PILOT_OPEN", "true");
  try {
    const w: World = { familyExists: true, tester: true, kids: [LILY_KID, ZED_KID], rpc: { status: "ok", family_id: FAM, child_id: ZED, unlocked: true } };
    const calls = world(w);
    const pass = await signWiredToken({ familyId: APP, purpose: "pilot" });
    const res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Zed", grade: 5 } }), { "x-wired-pass": pass });
    const out = await res.json();
    assertEquals(res.status, 200, JSON.stringify(out));
    assertEquals((await verifyWiredToken(out.token, "results"))?.childId, undefined);
    assertEquals(rpcOf(calls)[0].body.p.email, "tester@example.com");
  } finally {
    Deno.env.set("WIRED_ENABLED", "true");
    Deno.env.delete("WIRED_PILOT_OPEN");
  }
});

Deno.test("a one-child link cannot reach another child elsewhere (wired-matches, the W9 family endpoints) nor save the family's filters", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, ZED_KID] };
  const oneChild = await signWiredToken({ familyId: FAM, purpose: "results", childId: ZED });
  let calls = world(w);
  let res = await post(matchesHandler, "wired-matches", { token: oneChild, child_id: LILY, filters: {} });
  assertEquals(res.status, 404);
  assert(!calls.some((c) => c.path.includes(LILY)), "never even read");
  calls = world({ ...w, kids: [LILY_KID, { ...ZED_KID, unlocked_via: "free" }] });
  res = await post(matchesHandler, "wired-matches", { token: oneChild, child_id: ZED, filters: { state: "TN", esaOnly: true } });
  assertEquals(res.status, 200);
  assert(!calls.some((c) => c.path.startsWith("wired_family_prefs")), "a one-child link never writes the family's saved filters");
  world(w);
  const fam = await familyChildRequest(new Request("https://fn/wired-observers", { method: "POST", body: JSON.stringify({ token: oneChild, child_id: LILY }) }), "wired-observers");
  assert(fam instanceof Response && fam.status === 404);
  assert(grantCovers({ childId: undefined }, LILY) && grantCovers({ childId: ZED }, ZED) && !grantCovers({ childId: ZED }, LILY));
});

Deno.test("the private-link email: approved words, the family link + UTM, nothing typed on the page", async () => {
  const mail = buildLinkEmail({ nickname: "Lily", resultsToken: "TOK" });
  assertEquals(mail.buttonUrl, "https://edeninstitute.health/wired/results?t=TOK&utm_source=email&utm_medium=email&utm_campaign=learner_quiz&utm_content=results_link");
  assertStringIncludes(mail.text, "You already have Lily's results, so here is your private link to them.");
  assertEquals(mail.text.includes("this school year"), false); // Camila 12/15 "All 3 OK": line 1 without it
  assertStringIncludes(mail.text, "303 Holly Cir, Unit 3262, Clarksville, TN 37043");
  assert(!/—/.test(mail.text + LINK_EMAIL.lines.join("")), "no em dashes");
  assert(!/\[[^\]]+\]/.test(mail.text.replace("[button]", "")), "no unfilled placeholder");
});

// ── Round 2 (independent review, 2026-12-15) ─────────────────────────────────────────────────────────────────────────

/** Every write a request made to the family's data (anything but the rate bucket, the link log and the email). */
const familyWrites = (calls: Call[]) => calls.filter((c) => c.method !== "GET" && c.path !== "" &&
  !c.path.startsWith("rpc/checkout_rate_bump") && !c.path.startsWith("rpc/email_send_blocked") && !c.path.startsWith("email_oneoff_log"));

Deno.test("round 2: an EARLIER-year child, unproven (after July 1): 409, nothing written (no grade, results or rater row), the link emailed", async () => {
  // Lily is on file from last school year; mom has not retaken her this year.
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID], momDone: [], rpc: { status: "ok", family_id: FAM, child_id: LILY, unlocked: true } };
  for (const [n, typed] of [quiz({ child: { nickname: "lily", grade: 4 } }), quiz({ child: { nickname: "Lily", grade: 4 }, child_id: LILY })].entries()) {
    const calls = world(w);
    const res = await post(submitHandler, "wired-submit", typed);
    const text = await res.text();
    await settle();
    assertEquals(res.status, 409);
    assertEquals(JSON.parse(text), { status: "already_completed", emailed: true, this_year: false });
    assertEquals(rpcOf(calls).length, 0, "wired_submit never ran: no grade change, no results, no session");
    assertEquals(familyWrites(calls), []);
    assertEquals(resendOf(calls).map((m) => m.body.to), n === 0 ? [[MOM]] : [], "emailed once; the second try within 24 hours sends nothing");
  }
});

Deno.test("round 2: the same child WITH her yearly-retake link for that child is saved (a one-child link); another child's retake link is not proof", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID], momDone: [], rpc: { status: "ok", family_id: FAM, child_id: LILY, unlocked: true } };
  const lilyRetake = await signWiredToken({ familyId: FAM, purpose: "retake", childId: LILY });
  let calls = world(w);
  let res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Lily", grade: 4 }, child_id: LILY }), { "x-wired-retake": lilyRetake });
  const out = await res.json();
  assertEquals(res.status, 200, JSON.stringify(out));
  assertEquals(rpcOf(calls).length, 1);
  const grant = await verifyWiredToken(out.token, "results");
  assertEquals([grant?.familyId, grant?.childId], [FAM, LILY], "the retake proves that one child, not the family");
  const benRetake = await signWiredToken({ familyId: FAM, purpose: "retake", childId: BEN });
  calls = world(w);
  res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Lily", grade: 4 } }), { "x-wired-retake": benRetake });
  assertEquals(res.status, 409);
  assertEquals(rpcOf(calls).length, 0);
});

Deno.test("round 2: her saved family link in x-wired-results proves her family even when x-wired-pass carries another pass", async () => {
  const w: World = { familyExists: true, kids: [LILY_KID, BEN_KID], momDone: [], rpc: { status: "ok", family_id: FAM, child_id: LILY, unlocked: true } };
  const calls = world(w);
  const res = await post(submitHandler, "wired-submit", quiz({ child: { nickname: "Lily", grade: 4 }, first_name: "Sarah" }),
    { "x-wired-results": await familyLink(), "x-wired-pass": "rater:teen:not-a-real-code" });
  const out = await res.json();
  assertEquals(res.status, 200);
  assertEquals((await verifyWiredToken(out.token, "results"))?.childId, undefined);
  assertEquals(rpcOf(calls)[0].body.p.first_name, "Sarah");
});

Deno.test("round 2: the private-link email goes at most ONCE per address per 24 hours (a durable row), Resend 409 = sent", async () => {
  const log = new Map<string, string>();
  const w: World = { familyExists: true, kids: [LILY_KID], linkLog: log };
  const DB = { url: "https://db", key: "service-role-key-for-tests" };
  const t0 = new Date("2026-12-15T15:00:00Z");
  let calls = world(w);
  assertEquals(await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: t0 }), "sent");
  const key = resendOf(calls)[0].headers["Idempotency-Key"];
  assertEquals(key, `wired-results-link-${FAM}-${t0.toISOString()}`);
  for (const h of [1, 12, 23.9]) {
    calls = world(w);
    assertEquals(await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: new Date(t0.getTime() + h * 3600_000) }), "already_sent");
    assertEquals(resendOf(calls).length, 0);
  }
  calls = world(w);
  assertEquals(await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: new Date(t0.getTime() + 25 * 3600_000) }), "sent");
  assertEquals(resendOf(calls).length, 1);
  // Resend 409 for this claim's key: already sent, not an error
  log.clear();
  world({ ...w, resendStatus: 409 });
  assertEquals(await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: t0 }), "already_sent");
  // a failed send gives the claim back, so the next quiz can email her
  log.clear();
  world({ ...w, resendStatus: 500 });
  let threw = false;
  try { await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: t0 }); } catch { threw = true; }
  assert(threw);
  calls = world(w);
  assertEquals(await sendResultsLinkEmail(DB, FAM, LILY, { resendKey: "re", now: new Date(t0.getTime() + 60_000) }), "sent");
});

// 2026-12-22 (Lane NP finding 1): the results page sends no ranking, and hers from the quiz was lost to the default order.
Deno.test("wired-matches: no ranking sent = the ranking she gave in this child's quiz; a saved one, then a sent one, wins; only a SENT one is saved", async () => {
  const quizR = ["wiring", "budget", "prep", "siblings"], savedR = ["prep", "wiring", "budget", "siblings"], sentR = ["budget", "wiring", "prep", "siblings"];
  const run = async (w: Partial<World>, ranking: unknown, token?: string) => {
    const calls = world({ familyExists: true, kids: [LILY_KID], quizRanking: quizR, ...w });
    const res = await post(matchesHandler, "wired-matches", { token: token ?? await familyLink(), child_id: LILY, filters: {}, ranking });
    assertEquals(res.status, 200);
    return { ranking: (await res.json()).ranking, saved: calls.find((c) => c.method === "POST" && c.path.startsWith("wired_family_prefs"))?.body };
  };
  let r = await run({}, null);
  assertEquals(r.ranking, quizR);
  assertEquals("priority_ranking" in r.saved, false, "one child's quiz ranking is never written to the family row");
  assertEquals((await run({ savedRanking: savedR }, null)).ranking, savedR);
  r = await run({ savedRanking: savedR }, sentR);
  assertEquals(r.ranking, sentR);
  assertEquals(r.saved.priority_ranking, sentR);
  const oneChild = await signWiredToken({ familyId: FAM, purpose: "results", childId: LILY });
  assertEquals((await run({ savedRanking: savedR }, null, oneChild)).ranking, quizR, "a one-child link: her quiz ranking, no family row read");
  assertEquals((await run({ quizRanking: undefined }, null)).ranking.length > 0, true, "an old result with no snapshot still gets the default order");
});
