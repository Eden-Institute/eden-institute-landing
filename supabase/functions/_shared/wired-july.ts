// supabase/functions/_shared/wired-july.ts
// Queues the July 1 / July 15 check-in emails (spec 7.5, answer 35). Called by wired-cron daily.
//
// Opt-outs (deep audit area 8, 2026-11-30): these rows are queued by a cron, months after the quiz,
// so their created_at is always later than any opt-out. email_send_blocked only blocks a list opt-out
// (or a voluntary Resend unsubscribe) dated at or after the time it is given, so checking with the
// row's created_at, as the drain does, let a December "unsubscribe from these emails" through in July.
// The 11/17 rule is that an opt-out stops what came before it and only a NEW sign-up reopens a series.
// So each family is checked here against the time of its LATEST quiz result: an opt-out after that
// blocks July; a family that took the quiz again after opting out gets July (they came back).
// A failed check skips that family (fail closed) and is counted; the next cron run retries it.

import { type Db, pg } from "./wired-submit-flow.ts";
import { centralDay, centralMorning } from "./send-day-guard.ts";
import { quizYear } from "./wired-engine.ts";

/** Which July email a Central date gets: position 1 on July 1, position 2 on July 15, else none. */
export function julyPositionFor(day: string): 1 | 2 | null {
  const md = day.slice(5);
  return md === "07-01" ? 1 : md === "07-15" ? 2 : null;
}

interface ResultRow { child_id: string; computed_at?: string | null; wired_children: { family_id: string; removed_at: string | null; wired_families: { email: string } | null } | null }

export async function queueJuly(db: Db, asOf: Date, dryRun = false): Promise<Record<string, unknown>> {
  const day = centralDay(asOf);
  const position = julyPositionFor(day);
  if (!position) return { position: null, queued: 0 };
  const prior = quizYear(asOf) - 1; // on July 1 the new quiz year has just begun
  const rows = await pg<ResultRow[]>(db,
    `wired_results?quiz_year=eq.${prior}&select=child_id,computed_at,wired_children!inner(family_id,removed_at,wired_families!inner(email))`);
  const families = new Map<string, string>();
  const lastQuiz = new Map<string, string | null>();
  for (const r of rows ?? []) {
    const c = r.wired_children;
    if (!c || c.removed_at || !c.wired_families) continue; // a deleted family is gone (hard delete)
    families.set(c.family_id, c.wired_families.email);
    const at = r.computed_at ?? null;
    const prev = lastQuiz.get(c.family_id);
    if (prev === undefined || (at && (!prev || Date.parse(at) > Date.parse(prev)))) lastQuiz.set(c.family_id, at);
  }
  // One row per family per date: skip families already queued for this July email this year.
  const since = new Date(asOf.getTime() - 20 * 86_400_000).toISOString();
  const done = new Set((await pg<{ family_id: string }[]>(db,
    `wired_email_queue?kind=eq.july&position=eq.${position}&created_at=gte.${encodeURIComponent(since)}&select=family_id`) ?? []).map((r) => r.family_id));
  const at = centralMorning(asOf, 0);
  const scheduled = (at > asOf ? at : asOf).toISOString();
  let suppressed = 0;
  let checkFailed = 0;
  const allowed: Array<[string, string]> = [];
  for (const [family_id, email] of families) {
    if (done.has(family_id)) continue;
    try {
      // p_queued_at null (no result time) means any learner opt-out blocks: the strict side.
      const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
        method: "POST",
        body: JSON.stringify({ p_email: email, p_list: "learner", p_queued_at: lastQuiz.get(family_id) ?? null }),
      });
      if (blocked === false) allowed.push([family_id, email]);
      else suppressed++;
    } catch (err) {
      checkFailed++;
      console.error("wired-july: opt-out check failed, family skipped this run", family_id, err instanceof Error ? err.message : String(err));
    }
  }
  const toQueue = allowed.map(([family_id, email]) => ({
    family_id, email: email.trim().toLowerCase(), child_id: null, kind: "july", position, scheduled_for: scheduled,
  }));
  if (toQueue.length && !dryRun) {
    await pg(db, "wired_email_queue", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(toQueue) });
  }
  return {
    position, prior_quiz_year: prior, families: families.size, already: done.size, suppressed, check_failed: checkFailed,
    queued: dryRun ? 0 : toQueue.length, would_queue: toQueue.length,
  };
}
