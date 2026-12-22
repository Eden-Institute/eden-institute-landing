// supabase/functions/_shared/wired-tester-link.ts
//
// A picked tester who HAS finished a quiz and asks for her link again (Lane NP, 2026-12-18 + 12-22): her "You're in"
// link is no use to her any more, so she gets the email that opens HER page:
//   1. the newest pilot step email she was already sent (Survey 3 is open / the 30-day retake), while it is still true, or
//   2. when none has gone yet, or that step is done, Email 1 again (her results link; the tester version while Survey 1 is next). It is
//      queued, so the usual sender (wired-pdf -> wired-email-drain.ts) builds it with its PDF, opt-out check and retries.
// Only approved emails, only to the address on file, and never anything about her on the screen. At most
// SENDS_PER_DAY per address in about a day, whoever is asking (the callers also cap each IP).

import { bumpRateBucket } from "./rate-bucket.ts";
import { applyUnsub } from "./email-unsubscribe.ts";
import { classifyResendResponse } from "./resend-idempotency.ts";
import { selectedPilot } from "./wired-pilot.ts";
import { buildPilotStepEmail, decidePilotStep, type PilotStepKind } from "./wired-pilot-step-email.ts";
import { type Db, pg } from "./wired-submit-flow.ts";
import { signWiredToken } from "./wired-token.ts";

/** Two, not one: a send Resend refused counts too, and she must be able to try again. */
export const SENDS_PER_DAY = 2;
const WINDOW_SECONDS = 25 * 3600;

/**
 *   "sent"    a step email went now
 *   "queued"  Email 1 is in the queue (the caller nudges the sender)
 *   "earlier" she has had enough of them today, or one is already waiting to go
 *   "none"    not a selected tester with a finished quiz, or she unsubscribed from the quiz emails
 *   "failed"  it could not be sent; she can try again
 */
export type TesterLinkResult = "sent" | "queued" | "earlier" | "none" | "failed";

export async function resendTesterLink(db: Db, email: string, o: { resendKey: string; from: string; replyTo: string; now?: Date }): Promise<TesterLinkResult> {
  const now = o.now ?? new Date();
  const to = email.trim().toLowerCase();
  try {
    if (!(await selectedPilot(db, to))) return "none";
    const fam = (await pg<{ id: string; first_name: string | null }[]>(db, `wired_families?email=eq.${encodeURIComponent(to)}&select=id,first_name&limit=1`))?.[0];
    if (!fam) return "none";
    // Her children as the tester page lists them: the oldest unlocked one is the child her steps are about.
    const kids = (await pg<{ id: string; nickname: string }[]>(db,
      `wired_children?family_id=eq.${fam.id}&removed_at=is.null&unlocked_via=not.is.null&select=id,nickname&order=created_at.asc`)) ?? [];
    if (!kids.length) return "none";
    const done = await pg<{ id: string }[]>(db, `wired_sessions?family_id=eq.${fam.id}&completed_at=not.is.null&select=id&limit=1`);
    if (!done?.length) return "none";
    // p_queued_at null = ANY earlier learner opt-out blocks. A date here would let an older opt-out through, and anyone
    // can type her address into this form.
    const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
      method: "POST", body: JSON.stringify({ p_email: to, p_list: "learner", p_queued_at: null }),
    });
    if (blocked !== false) return "none";
    const n = await bumpRateBucket({ supabaseUrl: db.url, serviceKey: db.key, key: `wired_tester_link:${to}`, windowSeconds: WINDOW_SECONDS });
    if (n === null) throw new Error("the send counter did not answer"); // never mail uncounted
    if (n > SENDS_PER_DAY) return "earlier";

    const last = (await pg<{ kind: PilotStepKind; child_id: string | null }[]>(db,
      `wired_email_queue?family_id=eq.${fam.id}&kind=in.(pilot_survey3_open,pilot_retake_open)&sent_at=not.is.null&select=kind,child_id&order=sent_at.desc&limit=1`))?.[0];
    // The sender's own rule (wired-pilot-step-email.ts): a step she has finished, or that is not open, is never announced.
    const step = last ? await decidePilotStep(db, { ...last, family_id: fam.id } as Parameters<typeof decidePilotStep>[1], now) : null;
    if (!last || !step || !("send" in step)) {
      const waiting = await pg<{ id: string }[]>(db,
        `wired_email_queue?family_id=eq.${fam.id}&kind=eq.drip&position=eq.1&sent_at=is.null&failed_at=is.null&skipped_reason=is.null&select=id&limit=1`);
      if (waiting?.length) return "earlier";
      await pg(db, "wired_email_queue", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ family_id: fam.id, child_id: kids[0].id, email: to, kind: "drip", position: 1, scheduled_for: now.toISOString() }),
      });
      return "queued";
    }

    if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
    const mail = buildPilotStepEmail(last.kind, { ...step.send, resultsToken: await signWiredToken({ familyId: fam.id, purpose: "results" }) });
    const { html, headers } = await applyUnsub(mail.html, to, "learner");
    const { html: text } = await applyUnsub(mail.text, to, "learner");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      // Its own key per ask: the first send's key would answer with the old send for 24 hours.
      headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-tester-link:${fam.id}:${now.getTime()}` },
      body: JSON.stringify({ from: o.from, reply_to: o.replyTo, to: [to], subject: mail.subject, html, text, headers, tags: [{ name: "category", value: `wired_${last.kind}_again` }] }),
      signal: AbortSignal.timeout(15_000), // she is watching a "sending" screen
    });
    const body = await res.text().catch(() => "");
    if (classifyResendResponse(res.status, body) === "refused") throw new Error(`Resend ${res.status}: ${body.slice(0, 300)}`);
    return "sent";
  } catch (err) {
    console.error("wired-pilot: could not resend a finished tester's link:", err instanceof Error ? err.message : String(err));
    return "failed";
  }
}
