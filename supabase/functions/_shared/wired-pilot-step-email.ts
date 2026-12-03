// supabase/functions/_shared/wired-pilot-step-email.ts
//
// Fearfully & Wonderfully Wired pilot: the automatic "step is open" emails (Wired_Quiz_Pilot_Pieces.md section 11,
// APPROVED by Camila 2026-12-02 20:58 CT, both "Use as written"; snapshot in docs/wired-copy/).
//   pilot_survey3_open  "Survey 3 is open"                   once per family, Survey 3 opens STEP3_AFTER_DAYS after Survey 2
//   pilot_retake_open   "Time for [Nickname]'s 30-day retake" once per child, the retake opens RETAKE_AFTER_DAYS after
//                                                             her first quiz for that child (on her tester page it shows
//                                                             once Survey 3 is done, so it opens at the later of the two)
// Why: no email told a tester either step had opened (wired_email_queue kinds were only drip, july, observer_*,
// teen_ready, pdf_update), so a tester could sit at a finished survey and never come back.
//
// Timing (both, as approved): 8:00 AM CT on the first morning at or after the step opens. If one of her drip
// emails is already scheduled that same morning, the next morning instead (and again, until a free morning);
// a sales email a tester never gets (#4, #6, #10) does not count (Camila 2026-12-03).
// planPilotStepEmails (run by wired-pdf, every 5 minutes, only while WIRED_PILOT_OPEN is "true") queues one row
// per family / child; the wired email drain sends it (sendPilotStep) and, at send time, skips it when the step is
// already done or she has unsubscribed (the shared learner opt-out rule), and holds it a day if another Eden
// nurture email already went to her that day (the one-a-day guard). The button goes to her tester page
// (pilotPageUrl(results token)). Footer: the approved pilot footer sentence, then Unsubscribe, Delete my quiz data
// and the address, the way the learner emails lay it out.

import { type Db, pg } from "./wired-submit-flow.ts";
import { BRAND, emailShell } from "./nurture-email-templates.ts";
import { tagEmailHtml, tagEmailText } from "./email-utm.ts";
import { applyUnsub } from "./email-unsubscribe.ts";
import { signWiredToken } from "./wired-token.ts";
import { nextStep, PILOT_TESTER_SKIPS, RETAKE_AFTER_DAYS, selectedPilot, STEP3_AFTER_DAYS } from "./wired-pilot.ts";
import { PILOT_NEXT_STEP, pilotPageUrl } from "./wired-pilot-next-step.ts";
import { centralDay, centralMorning, claimSendDay, nextCentralMorning, releaseSendDay } from "./send-day-guard.ts";
import { classifyResendResponse } from "./resend-idempotency.ts";
import { notifyFounder } from "./lulu-fulfillment.ts";

export type PilotStepKind = "pilot_survey3_open" | "pilot_retake_open";
export const PILOT_STEP_KINDS: ReadonlySet<string> = new Set<PilotStepKind>(["pilot_survey3_open", "pilot_retake_open"]);

/** APPROVED copy, word for word (section 11). [First name] -> "Hi [First name]," greeting; [Nickname] filled. */
export const PILOT_STEP_EMAIL: Record<PilotStepKind, { subject: string; body: string[]; button: string; utm: string }> = {
  pilot_survey3_open: {
    subject: "Survey 3 is open",
    body: [
      "Thank you for testing the quiz. Survey 3 is open now. It asks how the Learner Blueprint and Family Map have worked in your home these past two weeks. When you finish it, your gift unlocks: Chapter 1 of my upcoming book, Unschooled by Design.",
      "[button]",
      "If anything got in the way, just reply and tell me. I read every one.",
    ],
    button: "Answer Survey 3",
    utm: "pilot_survey3_open",
  },
  pilot_retake_open: {
    subject: "Time for [Nickname]'s 30-day retake",
    body: [
      "It's been a month since you took the quiz for [Nickname]. Your last step as a tester is a quick retake and Survey 4. We're checking whether the quiz gives a similar picture twice, and some change is normal, because kids really do change. When you finish, your last gift unlocks: Chapter 4 of Unschooled by Design.",
      "[button]",
      "If anything got in the way, just reply and tell me. I read every one.",
    ],
    button: "Start the retake",
    utm: "pilot_retake_open",
  },
};

const ADDRESS = "Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043";
const INK = BRAND.footerOnForest;
const DELETE_PAGE = "https://edeninstitute.health/wired/delete";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fillNick = (s: string, nickname: string) => s.replace(/\[Nickname\]/g, nickname);

export interface PilotStepEmail { subject: string; html: string; text: string; buttonUrl: string }

/** The email as approved. Leaves {{UNSUB_URL}} for applyUnsub (list `learner`). */
export function buildPilotStepEmail(kind: PilotStepKind, o: { firstName: string | null; nickname: string; resultsToken: string }): PilotStepEmail {
  const c = PILOT_STEP_EMAIL[kind];
  const nick = o.nickname.trim();
  if (kind === "pilot_retake_open" && !nick) throw new Error("the retake email needs the child's nickname");
  const subject = fillNick(c.subject, nick);
  const body = c.body.map((s) => fillNick(s, nick));
  for (const s of body) if (s !== "[button]" && /\[[^\]]+\]/.test(s)) throw new Error(`${kind}: unfilled placeholder in "${s}"`);
  const buttonUrl = pilotPageUrl(o.resultsToken);
  const greeting = o.firstName?.trim() ? `Hi ${o.firstName.trim()},` : "Hi,";
  const p = (s: string) => `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};">${esc(s)}</p>`;
  const button = `<p style="margin:8px 0 24px 0;text-align:center;"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#2C3E2D;color:#FFFFFF;font-family:Georgia,serif;font-size:15px;font-weight:bold;text-decoration:none;padding:12px 26px;border-radius:4px;">${esc(c.button)}</a></p>`;
  const footerLine = PILOT_NEXT_STEP.footerSentence;
  const html = emailShell(
    p(greeting) + body.map((s) => (s === "[button]" ? button : p(s))).join("") +
      `<p style="margin:24px 0 0 0;font-family:Georgia,serif;font-size:16px;font-weight:bold;">Camila</p>` +
      `<p style="margin:4px 0 0 0;font-family:Georgia,serif;font-size:14px;">The Eden Institute</p>`,
    `<tr><td style="font-family:Georgia,serif;font-size:12px;color:${INK};text-align:center;">${esc(footerLine)}</td></tr>
<tr><td style="font-family:Georgia,serif;font-size:12px;color:${INK};text-align:center;padding-top:6px;">${ADDRESS}</td></tr>
<tr><td style="text-align:center;padding-top:8px;"><a href="{{UNSUB_URL}}" style="font-family:Georgia,serif;font-size:12px;color:${INK};text-decoration:underline;">Unsubscribe from these emails</a> &middot; <a href="${DELETE_PAGE}" style="font-family:Georgia,serif;font-size:12px;color:${INK};text-decoration:underline;">Delete my quiz data</a></td></tr>`,
    { shopCard: false },
  );
  const text = [
    greeting, ...body.map((s) => (s === "[button]" ? `${c.button}: ${buttonUrl}` : s)), "Camila", "The Eden Institute", "",
    footerLine, ADDRESS.replace("&middot;", "·"), "Unsubscribe from these emails: {{UNSUB_URL}}", `Delete my quiz data: ${DELETE_PAGE}`,
  ].join("\n\n");
  // The page link carries her results token (t=), which the UTM tagger leaves alone (TOKEN_PARAMS); same tags as the
  // other pilot emails (medium nurture, campaign wired_pilot, content per email).
  const tag = { medium: "nurture" as const, campaign: "wired_pilot", content: c.utm };
  return { subject, html: tagEmailHtml(html, tag), text: tagEmailText(text, tag), buttonUrl };
}

// ── Timing ──────────────────────────────────────────────────────────────────

/** 8:00 AM CT on the first morning at or after `at`. */
export function firstMorningAtOrAfter(at: Date): Date {
  const same = centralMorning(at, 0);
  return same.getTime() >= at.getTime() ? same : centralMorning(at, 1);
}

/** That morning, moved a day at a time past any Central day she already has a drip email scheduled (max 14 days). */
export function sendMorning(opens: Date, busyDays: ReadonlySet<string>): Date {
  let at = firstMorningAtOrAfter(opens);
  for (let i = 0; i < 14 && busyDays.has(centralDay(at)); i++) at = centralMorning(at, 1);
  return at;
}

// ── Planning (wired-pdf, every 5 minutes while the pilot is open) ───────────

interface ProgressRow { family_id: string; child_id: string | null; step2_at: string | null; step3_at: string | null; step4_at: string | null }
const DAY_MS = 86_400_000;

async function busyDaysFor(db: Db, email: string): Promise<Set<string>> {
  // Her drip (and July) emails: every row still meant to go (sent, or waiting), by the Central day it is scheduled.
  // A sales email a tester never gets (PILOT_TESTER_SKIPS, skipped at send time) does not hold a morning: only a
  // planner for selected testers calls this (Camila 2026-12-03, via NP's tap).
  const rows = (await pg<{ scheduled_for: string; kind: string; position: number | null }[]>(db,
    `wired_email_queue?email=eq.${encodeURIComponent(email)}&kind=in.(drip,july)&skipped_reason=is.null&failed_at=is.null&select=scheduled_for,kind,position`)) ?? [];
  return new Set(rows
    .filter((r) => !(r.kind === "drip" && r.position !== null && PILOT_TESTER_SKIPS.has(r.position)))
    .map((r) => centralDay(new Date(r.scheduled_for))));
}

/** When her step opens, or null when there is nothing to plan for that kind yet. */
export async function stepOpensAt(db: Db, kind: PilotStepKind, p: ProgressRow): Promise<Date | null> {
  if (kind === "pilot_survey3_open") {
    if (!p.step2_at || p.step3_at) return null;
    return new Date(Date.parse(p.step2_at) + STEP3_AFTER_DAYS * DAY_MS);
  }
  if (!p.step3_at || p.step4_at || !p.child_id) return null;
  const first = (await pg<{ completed_at: string }[]>(db,
    `wired_sessions?family_id=eq.${p.family_id}&child_id=eq.${p.child_id}&rater_role=eq.mom&is_pilot_retake=eq.false&completed_at=not.is.null&select=completed_at&order=completed_at.asc&limit=1`))?.[0];
  if (!first) return null;
  const retake = await pg<{ id: string }[]>(db,
    `wired_sessions?family_id=eq.${p.family_id}&child_id=eq.${p.child_id}&is_pilot_retake=eq.true&completed_at=not.is.null&select=id&limit=1`);
  if ((retake ?? []).length) return null; // the retake is done; Survey 4 is all that is left
  return new Date(Math.max(Date.parse(first.completed_at) + RETAKE_AFTER_DAYS * DAY_MS, Date.parse(p.step3_at)));
}

/** Queues each tester's "step is open" email once (a unique index backs the once-only rule). */
export async function planPilotStepEmails(db: Db, o: { dryRun?: boolean } = {}): Promise<Record<string, unknown>> {
  const out = { families: 0, queued: 0, details: [] as unknown[] };
  const progress = (await pg<ProgressRow[]>(db, "wired_pilot_progress?step2_at=not.is.null&step4_at=is.null&select=family_id,child_id,step2_at,step3_at,step4_at")) ?? [];
  for (const p of progress) {
    const fam = (await pg<{ email: string }[]>(db, `wired_families?id=eq.${p.family_id}&select=email&limit=1`))?.[0];
    if (!fam || !(await selectedPilot(db, fam.email))) continue;
    out.families++;
    const have = (await pg<{ kind: string; child_id: string | null }[]>(db,
      `wired_email_queue?family_id=eq.${p.family_id}&kind=in.(pilot_survey3_open,pilot_retake_open)&select=kind,child_id`)) ?? [];
    for (const kind of ["pilot_survey3_open", "pilot_retake_open"] as PilotStepKind[]) {
      if (have.some((h) => h.kind === kind && (kind === "pilot_survey3_open" || h.child_id === p.child_id))) continue;
      const opens = await stepOpensAt(db, kind, p);
      if (!opens) continue;
      const at = sendMorning(opens, await busyDaysFor(db, fam.email));
      if (o.dryRun) { out.details.push({ family: p.family_id, kind, opens: opens.toISOString(), scheduled_for: at.toISOString(), dry_run: true }); continue; }
      try {
        await pg(db, "wired_email_queue", {
          method: "POST", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ family_id: p.family_id, child_id: p.child_id, email: fam.email.trim(), kind, scheduled_for: at.toISOString() }),
        });
        out.queued++; out.details.push({ family: p.family_id, kind, scheduled_for: at.toISOString() });
      } catch (err) {
        // A 409 from the once-only index = another run queued it a moment ago.
        const msg = err instanceof Error ? err.message : String(err);
        if (!/ 409:/.test(msg)) throw err;
      }
    }
  }
  return out;
}

// ── Sending (called by the wired email drain for these two kinds) ───────────

export interface StepRow { id: string; family_id: string | null; email: string; child_id: string | null; kind: string; retry_count: number; created_at: string }
export interface StepSendOptions { resendKey: string; from: string; replyTo: string; dryRun?: boolean; testTo?: string }
type Out = { sent: number; skipped: number; deferred: number; failed: number; details: unknown[] };
const MAX_TRIES = 5;

/** What to do with the row now: send it (with the email's fill-ins), skip it, or move it to a later morning. */
export async function decidePilotStep(db: Db, row: StepRow, now: Date = new Date()): Promise<
  { send: { firstName: string | null; nickname: string } } | { skip: string } | { later: Date }
> {
  const kind = row.kind as PilotStepKind;
  if (!row.family_id || !row.child_id) return { skip: "no_family_or_child" };
  const fam = (await pg<{ first_name: string | null; email: string }[]>(db, `wired_families?id=eq.${row.family_id}&select=first_name,email&limit=1`))?.[0];
  if (!fam) return { skip: "family_deleted" };
  if (!(await selectedPilot(db, fam.email))) return { skip: "not_a_tester" };
  const kid = (await pg<{ nickname: string }[]>(db, `wired_children?id=eq.${row.child_id}&family_id=eq.${row.family_id}&removed_at=is.null&select=nickname&limit=1`))?.[0];
  if (!kid) return { skip: "child_removed" };
  const step = await nextStep(db, row.family_id, row.child_id, now);
  if (kind === "pilot_survey3_open") {
    if (step.next !== "family_map") return { skip: "step_done" };
    if (step.opens_at) return { later: firstMorningAtOrAfter(new Date(step.opens_at)) };
  } else {
    if (step.next === "done" || (step.next === "retake" && !step.retake_needed)) return { skip: "step_done" };
    if (step.next !== "retake") return { later: nextCentralMorning(now) }; // Survey 3 first: the retake shows after it
    if (step.opens_at) return { later: firstMorningAtOrAfter(new Date(step.opens_at)) };
  }
  return { send: { firstName: fam.first_name, nickname: kid.nickname } };
}

export async function sendPilotStep(
  db: Db, o: StepSendOptions, row: StepRow, out: Out,
  putBack: () => Promise<unknown>, skip: (reason: string) => Promise<void>, testOne: boolean,
): Promise<void> {
  const kind = row.kind as PilotStepKind;
  let claimed = false;
  const moveTo = async (at: Date, why: string) => {
    await pg(db, `wired_email_queue?id=eq.${row.id}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ retry_count: row.retry_count, scheduled_for: at.toISOString() }),
    });
    out.deferred++; out.details.push({ id: row.id, deferred: why, to: at.toISOString() });
  };
  try {
    const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
      method: "POST", body: JSON.stringify({ p_email: row.email, p_list: "learner", p_queued_at: row.created_at }),
    });
    if (blocked === true && !o.testTo) { await skip("suppressed"); return; }
    const d = await decidePilotStep(db, row);
    const test = !!(o.dryRun || o.testTo || testOne);
    if ("skip" in d) {
      if (test) { await putBack(); out.details.push({ id: row.id, would_skip: d.skip }); return; }
      await skip(d.skip); return;
    }
    if ("later" in d && !o.testTo) {
      if (o.dryRun || testOne) { await putBack(); out.details.push({ id: row.id, would_wait_until: d.later.toISOString() }); return; }
      await moveTo(d.later, "step_not_open_yet"); return;
    }
    const fill = "send" in d ? d.send : await (async () => {
      // A founder test of a row whose step is not open yet: build it anyway, with her real fill-ins.
      const fam = (await pg<{ first_name: string | null }[]>(db, `wired_families?id=eq.${row.family_id}&select=first_name&limit=1`))?.[0];
      const kid = (await pg<{ nickname: string }[]>(db, `wired_children?id=eq.${row.child_id}&select=nickname&limit=1`))?.[0];
      return { firstName: fam?.first_name ?? null, nickname: kid?.nickname ?? "" };
    })();
    const mail = buildPilotStepEmail(kind, { ...fill, resultsToken: await signWiredToken({ familyId: row.family_id!, purpose: "results" }) });
    if (o.dryRun) { await putBack(); out.details.push({ id: row.id, dry_run: true, kind, subject: mail.subject }); return; }
    // One Eden nurture email a day (answer 5). Founder test sends never claim the day.
    if (!o.testTo) {
      const c = await claimSendDay({ url: db.url, key: db.key }, row.email, "wired_email_queue", row.id);
      if (c === "taken") { await moveTo(nextCentralMorning(new Date()), "already_had_an_eden_email_today"); return; }
      claimed = c === "claimed";
    }
    const to = o.testTo || row.email;
    const { html, headers: unsubHeaders } = await applyUnsub(mail.html, to, "learner");
    const { html: text } = await applyUnsub(mail.text, to, "learner");
    if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-email-${o.testTo ? "test-" : ""}${row.id}` },
      body: JSON.stringify({ from: o.from, reply_to: o.replyTo, to: [to], subject: mail.subject, html, text, headers: unsubHeaders, tags: [{ name: "category", value: `wired_${kind}` }] }),
    });
    const resText = await res.text().catch(() => "");
    const outcome = classifyResendResponse(res.status, resText);
    if (outcome === "in_flight") { if (claimed) await releaseSendDay({ url: db.url, key: db.key }, row.id); claimed = false; await putBack(); out.details.push({ id: row.id, in_flight: true }); return; }
    if (outcome === "refused") throw new Error(`Resend ${res.status}: ${resText.slice(0, 300)}`);
    if (o.testTo) { await putBack(); out.details.push({ id: row.id, test_send: true, subject: mail.subject }); return; }
    claimed = false; // it went out: today stays claimed
    let resendId: string | null = null;
    try { resendId = (JSON.parse(resText) as { id?: string }).id ?? null; } catch { /* already_sent answers carry no id */ }
    await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_at: new Date().toISOString(), resend_id: resendId }) });
    out.sent++; out.details.push({ id: row.id, sent: true });
  } catch (err) {
    if (claimed) await releaseSendDay({ url: db.url, key: db.key }, row.id);
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    const final = row.retry_count + 1 >= MAX_TRIES;
    console.error(`wired email ${row.id} (${row.kind}) try ${row.retry_count + 1} failed${final ? " (giving up)" : ""}: ${msg}`);
    out.failed++; out.details.push({ id: row.id, error: msg });
    if (o.dryRun || o.testTo || testOne) { await putBack(); return; }
    if (final) {
      await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ failed_at: new Date().toISOString() }) });
      await notifyFounder("A Wired pilot email did NOT go out", [
        `A tester's "${PILOT_STEP_EMAIL[kind]?.subject ?? row.kind}" email failed 5 times and was given up.`, "",
        `Queue row: ${row.id}`, `Why: ${msg}`, "", "Her tester page still shows the step. Ask Claude (Lane 2) to look at it.",
      ].join("\n"));
    }
  }
}
