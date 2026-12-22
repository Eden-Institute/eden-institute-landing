// A finished tester asks for her link again (wired-tester-link.ts): which email goes, to whom, and when none does.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resendTesterLink, SENDS_PER_DAY } from "./wired-tester-link.ts";

const DB = { url: "https://x.supabase.co", key: "k" };
const O = { resendKey: "re_x", from: "Camila <a@b.c>", replyTo: "a@b.c", now: new Date("2026-12-22T17:00:00Z") };
const FAM = "11111111-1111-4111-8111-111111111111", K1 = "22222222-2222-4222-8222-222222222222", K2 = "33333333-3333-4333-8333-333333333333";
interface World { status?: string; family?: boolean; finished?: boolean; blocked?: boolean; hits?: number; last?: { kind: string; child_id: string }; waiting?: boolean; resend?: number }

function world(w: World) {
  Deno.env.set("WIRED_LINK_SECRET", "s".repeat(40));
  Deno.env.set("UNSUB_SIGNING_SECRET", "u".repeat(40));
  const seen = { mails: [] as Record<string, any>[], queued: [] as Record<string, any>[] };
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input), body = init.body ? JSON.parse(String(init.body)) : null;
    const ok = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
    if (url.startsWith("https://api.resend.com")) { seen.mails.push(body); return ok(w.resend ? { message: "no" } : { id: "m1" }, w.resend ?? 200); }
    if (url.includes("wired_pilot_applications?")) return ok([{ status: w.status ?? "selected" }]);
    if (url.includes("wired_families?")) return ok(w.family === false ? [] : [{ id: FAM, first_name: "Sarah" }]);
    if (url.includes("wired_children?")) return ok([{ id: K1, nickname: "Lily" }, { id: K2, nickname: "Ben" }]);
    if (url.includes("wired_sessions?")) return ok(w.finished === false ? [] : [{ id: "s1" }]);
    if (url.includes("rpc/email_send_blocked")) return ok(w.blocked === true);
    if (url.includes("rpc/checkout_rate_bump")) return ok(w.hits ?? 1);
    if (url.includes("wired_email_queue") && init.method === "POST") { seen.queued.push(body); return Promise.resolve(new Response(null, { status: 201 })); }
    if (url.includes("position=eq.1")) return ok(w.waiting ? [{ id: "q1" }] : []);
    if (url.includes("wired_email_queue?")) { assertStringIncludes(url, "sent_at=not.is.null"); assertStringIncludes(url, "order=sent_at.desc"); return ok(w.last ? [w.last] : []); }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return seen;
}

Deno.test("her newest step email goes again, to the address on file, with a link to her own page", async () => {
  for (const [last, subject] of [[{ kind: "pilot_survey3_open", child_id: K1 }, "Survey 3 is open"], [{ kind: "pilot_retake_open", child_id: K2 }, "Time for Ben's 30-day retake"]] as const) {
    const seen = world({ last });
    assertEquals(await resendTesterLink(DB, " Sarah@Example.com ", O), "sent");
    assertEquals([seen.mails.length, seen.queued.length], [1, 0]);
    assertEquals([seen.mails[0].to, seen.mails[0].subject], [["sarah@example.com"], subject]);
    assertStringIncludes(seen.mails[0].text, "https://edeninstitute.health/wired/pilot?t=");
    assert(!seen.mails[0].html.includes("{{UNSUB_URL}}") && !seen.mails[0].text.includes("{{UNSUB_URL}}"));
  }
});

Deno.test("no step email yet: Email 1 is queued for her oldest child, unless one is already waiting", async () => {
  const seen = world({});
  assertEquals(await resendTesterLink(DB, "sarah@example.com", O), "queued");
  assertEquals(seen.queued, [{ family_id: FAM, child_id: K1, email: "sarah@example.com", kind: "drip", position: 1, scheduled_for: O.now.toISOString() }]);
  assertEquals(seen.mails.length, 0);
  const wait = world({ waiting: true });
  assertEquals(await resendTesterLink(DB, "sarah@example.com", O), "earlier");
  assertEquals(wait.queued.length, 0);
  // the step email was about a child who is gone: Email 1, never a letter about a removed child
  const gone = world({ last: { kind: "pilot_retake_open", child_id: "44444444-4444-4444-8444-444444444444" } });
  assertEquals(await resendTesterLink(DB, "sarah@example.com", O), "queued");
  assertEquals(gone.mails.length, 0);
});

Deno.test("nobody else gets anything; the daily cap and a refused send are reported", async () => {
  const last = { kind: "pilot_survey3_open", child_id: K1 };
  for (const [w, want] of [
    [{ last, status: "applied" }, "none"], [{ last, status: "withdrawn" }, "none"], [{ last, family: false }, "none"], [{ last, finished: false }, "none"],
    [{ last, blocked: true }, "none"], [{ last, hits: SENDS_PER_DAY + 1 }, "earlier"],
  ] as [World, string][]) {
    const seen = world(w);
    assertEquals(await resendTesterLink(DB, "sarah@example.com", O), want, JSON.stringify(w));
    assertEquals([seen.mails.length, seen.queued.length], [0, 0], JSON.stringify(w));
  }
  const refused = world({ last, resend: 422 });
  assertEquals(await resendTesterLink(DB, "sarah@example.com", O), "failed");
  assertEquals(refused.mails.length, 1); // it was tried, and Resend said no
});
