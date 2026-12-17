// deno test --no-lock -A supabase/functions/_shared/wired-pilot-cover-runner.test.ts
//
// Ticket 1.4f (Camila 2026-12-14): when a later child is covered, wired_pilot_cover_child re-arms the tester's one pilot
// Family Map job (delivery_round + 1). These tests drive the real wired-pdf handler against a fake PostgREST and a fake
// Resend, and check that:
//   - a re-armed job (round 2) is built with every covered child and sent under a FRESH Idempotency-Key
//     ('wired-pdf-<id>-r2'), with the pilot delivery email, and marked sent only for the round it built;
//   - a round-0 job (every paid job, every first pilot send) keeps the old key 'wired-pdf-<id>' exactly;
//   - a failed build writes back only to the round it claimed (a re-arm made mid-build is not overwritten).

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DOMAINS, type Domain, type Scores } from "./wired-engine.ts";

const FAM = "11111111-1111-4111-8111-111111111111";
const KIDS = ["22222222-2222-4222-8222-222222222221", "22222222-2222-4222-8222-222222222222", "22222222-2222-4222-8222-222222222223"];
const JOB = "44444444-4444-4444-8444-444444444444";
const scores = Object.fromEntries(DOMAINS.map((d, i) => [d, 90 - i * 8])) as Scores;
const TOP3: Domain[] = DOMAINS.slice(0, 3) as Domain[];
const FA = { kids: "3", prep: "light", frustration: "time", approach: "charlotte_mason", budget: "100_300", esa: "no" };

Deno.env.set("SUPABASE_URL", "https://db");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key-for-tests");
Deno.env.set("RESEND_API_KEY", "re_test");
Deno.env.set("WIRED_LINK_SECRET", "x".repeat(48));

// Capture the handler instead of starting a server.
let handler: ((req: Request) => Promise<Response>) | null = null;
(Deno as unknown as { serve: unknown }).serve = (h: (req: Request) => Promise<Response>) => { handler = h; return {}; };
await import("../wired-pdf/index.ts");

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };
function world(job: Record<string, unknown>, opts: { failBuild?: boolean } = {}): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, headers, body });
    const ok = (v: unknown, status = 200) => Promise.resolve(new Response(v === null ? null : JSON.stringify(v), { status }));
    if (url.startsWith("https://api.resend.com/")) return ok({ id: "resend-1" });
    const p = decodeURIComponent(url.split("/rest/v1/")[1] ?? "");
    if (p.startsWith("wired_pdf_jobs?")) return method === "GET" ? ok([job]) : method === "PATCH" && p.includes("attempts=eq.") ? ok([job]) : ok(null, 204);
    if (p.startsWith("wired_families?")) return ok(opts.failBuild ? [] : [{ id: FAM, email: "tester@example.com", first_name: "Sarah" }]);
    // newest-first when asked (granted_at order = KIDS order, so Ana is the child added last)
    if (p.startsWith("wired_unlocks?")) return ok((p.includes("order=granted_at.desc") ? [...KIDS].reverse() : KIDS).map((child_id) => ({ child_id })));
    if (p.startsWith("wired_children?id=eq.")) {
      const i = KIDS.indexOf(p.slice("wired_children?id=eq.".length, p.indexOf("&")));
      return ok(i < 0 ? [] : [{ nickname: ["Lily", "Ben", "Ana"][i] }]);
    }
    if (p.startsWith("wired_children?")) return ok(KIDS.map((id, i) => ({ id, nickname: ["Lily", "Ben", "Ana"][i], grade: 2 + i, created_at: `2026-0${i + 1}-01T00:00:00Z` })));
    if (p.startsWith("wired_results?")) return ok([{ quiz_year: 2026, blended_scores: scores, top3: TOP3, computed_at: "2026-12-01T00:00:00Z", renaissance: false, matches_snapshot: null }]);
    if (p.startsWith("wired_sessions?")) return ok([{ family_answers: FA, completed_at: "2026-12-01T00:00:00Z", rater_role: "mom", observer_id: null, scores, top3: TOP3, bank_version: "g35-v1", engine_version: null, portrait_pick: null }]);
    return ok([]);
  }) as typeof fetch;
  return calls;
}
const run = (body: Record<string, unknown> = {}) =>
  handler!(new Request("https://fn/wired-pdf", { method: "POST", headers: { Authorization: "Bearer service-role-key-for-tests" }, body: JSON.stringify(body) }));
const pilotJob = (round: number | undefined) => ({
  id: JOB, family_id: FAM, child_id: null, order_id: null, buyer_id: null, kind: "family_map", quiz_year: 2026, attempts: 0, status: "queued",
  ...(round === undefined ? {} : { delivery_round: round }),
});
const resendOf = (calls: Call[]) => calls.filter((c) => c.url.startsWith("https://api.resend.com/"));
const endWrites = (calls: Call[]) => calls.filter((c) => c.method === "PATCH" && c.url.includes("wired_pdf_jobs") && !c.url.includes("attempts=eq."));

Deno.test("a re-armed pilot Family Map (round 2): every covered child, a FRESH Idempotency-Key, sent only for its round", async () => {
  const calls = world(pilotJob(2));
  const res = await run();
  const out = await res.json();
  assertEquals([res.status, out.sent], [200, true], JSON.stringify(out));
  const mail = resendOf(calls);
  assertEquals(mail.length, 1);
  assertEquals(mail[0].headers["Idempotency-Key"], `wired-pdf-${JOB}-r2`);
  const sent = mail[0].body as { to: string[]; attachments: unknown[]; text: string };
  assertEquals(sent.to, ["tester@example.com"]);
  assertEquals(sent.attachments.length, 1);
  // the approved RE-SEND version (Camila 2026-12-14): its subject, and its first line naming the child added last
  assertEquals((mail[0].body as { subject: string }).subject, "Your updated Family Learning Map");
  assert(sent.text.includes("Ana is in your Family Learning Map now! Your updated map is attached, with a full Blueprint for each child."));
  assert(!sent.text.includes("Thank you for the second survey!"));
  assert(sent.text.includes("You're getting this because you're testing the Fearfully & Wonderfully Wired quiz."));
  // the job read asked for the round; the covered children came from the pilot_family_map unlocks (all three)
  assert(calls.some((c) => c.method === "GET" && c.url.includes("wired_pdf_jobs?") && c.url.includes("delivery_round")));
  assert(calls.some((c) => decodeURIComponent(c.url).includes(`wired_unlocks?family_id=eq.${FAM}&product=eq.pilot_family_map`)));
  const kidsRead = calls.find((c) => c.url.includes("/wired_children?"))!;
  for (const k of KIDS) assert(decodeURIComponent(kidsRead.url).includes(k), `child ${k} is in the Family Map`);
  const w = endWrites(calls);
  assertEquals(w.length, 1);
  assert(w[0].url.includes(`id=eq.${JOB}&delivery_round=eq.2`), w[0].url);
  assertEquals((w[0].body as { status: string }).status, "sent");
});

Deno.test("round 0 (every paid job, and every first pilot send) keeps the old Idempotency-Key exactly", async () => {
  for (const round of [0, undefined]) {
    const calls = world(pilotJob(round));
    const out = await (await run()).json();
    assertEquals(out.sent, true, JSON.stringify(out));
    assertEquals(resendOf(calls)[0].headers["Idempotency-Key"], `wired-pdf-${JOB}`);
    // the first send after Survey 2 keeps its approved pilot subject and line
    const first = resendOf(calls)[0].body as { subject: string; text: string };
    assertEquals(first.subject, "Your Family Learning Map");
    assert(first.text.includes("Thank you for the second survey! Your Family Learning Map is attached, with a full Blueprint for each child."));
    assert(endWrites(calls)[0].url.includes(`delivery_round=eq.0`));
  }
});

Deno.test("a failed build writes back only to the round it claimed, and sends nothing", async () => {
  const calls = world(pilotJob(3), { failBuild: true });
  const res = await run();
  assertEquals(res.status, 500);
  assertEquals(resendOf(calls), []);
  const w = endWrites(calls);
  assertEquals(w.length, 1);
  assert(w[0].url.includes(`id=eq.${JOB}&delivery_round=eq.3`), w[0].url);
  assertEquals((w[0].body as { status: string }).status, "queued");
});

Deno.test("re-send wording only on a re-sent PILOT Family Map: never on a paid Family Map or a Blueprint", async () => {
  const { buildDeliveryEmail } = await import("./wired-delivery-email.ts");
  const paid = buildDeliveryEmail("family_map", { firstName: "Sarah", nickname: "Ana", resultsToken: "t", resend: true });
  assertEquals(paid.subject, "Your Family Learning Map");
  assert(!paid.text.includes("is in your Family Learning Map now"));
  const bp = buildDeliveryEmail("blueprint", { firstName: "Sarah", nickname: "Ana", resultsToken: "t", pilot: true, resend: true });
  assert(!bp.text.includes("is in your Family Learning Map now"));
  const re = buildDeliveryEmail("family_map", { firstName: "Sarah", nickname: "Ana", resultsToken: "t", pilot: true, resend: true });
  assertEquals(re.subject, "Your updated Family Learning Map");
  assert(re.text.includes("Ana is in your Family Learning Map now! Your updated map is attached, with a full Blueprint for each child."));
  assert(re.text.includes("You're getting this because you're testing the Fearfully & Wonderfully Wired quiz."));
});
