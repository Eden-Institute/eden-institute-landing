import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { julyPositionFor, queueJuly } from "./wired-july.ts";

Deno.test("julyPositionFor: July 1 -> 1, July 15 -> 2, any other day -> none", () => {
  assertEquals(julyPositionFor("2027-07-01"), 1);
  assertEquals(julyPositionFor("2027-07-15"), 2);
  assertEquals(julyPositionFor("2027-07-02"), null);
  assertEquals(julyPositionFor("2026-11-20"), null);
});

Deno.test("queueJuly: one row per family from last quiz year, skipping removed children, missing families and families already queued", async () => {
  const posted: Record<string, unknown>[][] = [];
  let resultsPath = "";
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.includes("/rpc/email_send_blocked")) return Promise.resolve(new Response("false"));
    if ((init.method ?? "GET") === "POST") { posted.push(JSON.parse(String(init.body))); return Promise.resolve(new Response(null, { status: 201 })); }
    if (url.includes("/wired_results?")) {
      resultsPath = url;
      if (url.includes("deleted_at")) return Promise.resolve(new Response(JSON.stringify({ code: "42703" }), { status: 400 }));
      return Promise.resolve(new Response(JSON.stringify([
        { child_id: "c1", wired_children: { family_id: "f1", removed_at: null, wired_families: { email: "A@x.com" } } },
        { child_id: "c2", wired_children: { family_id: "f1", removed_at: null, wired_families: { email: "A@x.com" } } },
        { child_id: "c3", wired_children: { family_id: "f2", removed_at: "2027-01-01", wired_families: { email: "b@x.com" } } },
        { child_id: "c4", wired_children: null },
        { child_id: "c5", wired_children: { family_id: "f4", removed_at: null, wired_families: { email: "d@x.com" } } },
      ])));
    }
    if (url.includes("/wired_email_queue?")) return Promise.resolve(new Response(JSON.stringify([{ family_id: "f4" }])));
    return Promise.resolve(new Response("[]"));
  }) as typeof fetch;
  const out = await queueJuly({ url: "https://db", key: "k" }, new Date("2027-07-01T13:00:00Z"));
  assertEquals(out.queued, 1);
  assertEquals(resultsPath.includes("quiz_year=eq.2026"), true);
  assertEquals(posted[0], [{ family_id: "f1", email: "a@x.com", child_id: null, kind: "july", position: 1, scheduled_for: "2027-07-01T13:00:00.000Z" }]);
  const none = await queueJuly({ url: "https://db", key: "k" }, new Date("2027-07-02T13:00:00Z"));
  assertEquals(none.queued, 0);
});

// Deep audit area 8 (2026-11-30): a cron-queued July row is always newer than any opt-out, so the
// family is checked at queue time against the time of its latest quiz result.
function julyFetch(blocked: (email: string, queuedAt: string | null) => boolean | "error", checks: Array<Record<string, unknown>>, posted: unknown[]) {
  return ((input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.includes("/rpc/email_send_blocked")) {
      const body = JSON.parse(String(init.body));
      checks.push(body);
      const v = blocked(body.p_email, body.p_queued_at);
      if (v === "error") return Promise.resolve(new Response("upstream", { status: 503 }));
      return Promise.resolve(new Response(JSON.stringify(v)));
    }
    if ((init.method ?? "GET") === "POST") { posted.push(JSON.parse(String(init.body))); return Promise.resolve(new Response(null, { status: 201 })); }
    if (url.includes("/wired_results?")) {
      return Promise.resolve(new Response(JSON.stringify([
        { child_id: "c1", computed_at: "2026-09-01T00:00:00Z", wired_children: { family_id: "f1", removed_at: null, wired_families: { email: "a@x.com" } } },
        { child_id: "c2", computed_at: "2026-10-05T00:00:00Z", wired_children: { family_id: "f1", removed_at: null, wired_families: { email: "a@x.com" } } },
        { child_id: "c3", computed_at: "2026-09-10T00:00:00Z", wired_children: { family_id: "f2", removed_at: null, wired_families: { email: "left@x.com" } } },
      ])));
    }
    return Promise.resolve(new Response("[]"));
  }) as typeof fetch;
}

Deno.test("queueJuly: a family who left the quiz emails after their last quiz is not queued; the check uses their LATEST quiz time", async () => {
  const checks: Array<Record<string, unknown>> = [];
  const posted: unknown[] = [];
  globalThis.fetch = julyFetch((email) => email === "left@x.com", checks, posted);
  const out = await queueJuly({ url: "https://db", key: "k" }, new Date("2027-07-01T13:00:00Z"));
  assertEquals(out.queued, 1);
  assertEquals(out.suppressed, 1);
  assertEquals(out.check_failed, 0);
  assertEquals((posted[0] as Array<{ family_id: string }>).map((r) => r.family_id), ["f1"]);
  const f1 = checks.find((c) => c.p_email === "a@x.com")!;
  assertEquals(f1.p_list, "learner");
  assertEquals(f1.p_queued_at, "2026-10-05T00:00:00Z");
});

Deno.test("queueJuly: a failed opt-out check skips that family (fail closed) and is counted", async () => {
  const checks: Array<Record<string, unknown>> = [];
  const posted: unknown[] = [];
  globalThis.fetch = julyFetch((email) => (email === "a@x.com" ? "error" : false), checks, posted);
  const out = await queueJuly({ url: "https://db", key: "k" }, new Date("2027-07-15T13:00:00Z"));
  assertEquals(out.position, 2);
  assertEquals(out.check_failed, 1);
  assertEquals(out.queued, 1);
  assertEquals((posted[0] as Array<{ family_id: string }>).map((r) => r.family_id), ["f2"]);
});

Deno.test("queueJuly: dry run checks opt-outs but writes nothing", async () => {
  const checks: Array<Record<string, unknown>> = [];
  const posted: unknown[] = [];
  globalThis.fetch = julyFetch(() => false, checks, posted);
  const out = await queueJuly({ url: "https://db", key: "k" }, new Date("2027-07-01T13:00:00Z"), true);
  assertEquals(out.would_queue, 2);
  assertEquals(out.queued, 0);
  assertEquals(posted.length, 0);
  assertEquals(checks.length, 2);
});
