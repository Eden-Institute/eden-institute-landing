// supabase/functions/_shared/wired-email-drain.ts
//
// Fearfully & Wonderfully Wired: sends due wired_email_queue rows. W8a: learner email 1 (kind 'drip',
// position 1: the results + the free PDF). W8b: learner emails 2-10 (kind 'drip', positions 2-10) and the
// July check-ins (kind 'july', position 1 = July 1, 2 = July 15), built by wired-email-learner.ts.
// Called by wired-pdf when no purchase PDF is waiting (purchases go first), at most EMAILS_PER_RUN rows a run.
//
// Emails 2-10 and July go through the one-a-day guard (_shared/send-day-guard.ts, answer 5): if the
// address already had an Eden nurture email today (Central), the row moves to 8 AM Central tomorrow.
// Email 1 is exempt (the results she just asked for). Skips: position 9 until 3+ approved pilot quotes
// exist; email 4 (the Blueprint offer) when that child already has a Blueprint or Family Map; email 7
// when no matched curriculum has a link; July for children already retested this quiz year.
//
// Each row: claim (compare-and-set on retry_count) -> skip if the shared opt-out / bounce /
// complaint rule blocks it (public.email_send_blocked, list 'learner', the same rule every Eden
// sender uses) or the child is locked or removed -> build the free PDF + email 1 -> send with a
// Resend Idempotency-Key per row -> mark sent. 5 tries, then failed_at and a founder email.

import { type Db, familyMapUpgradeFor, pg } from "./wired-submit-flow.ts";
import { isPilotJob, loadBlueprintData, renderJob, type PdfJob } from "./wired-pdf-job.ts";
import { buildCompleteMapEmail } from "./wired-delivery-email.ts";
import { buildEmailOne } from "./wired-email-one.ts";
import { applyUnsub } from "./email-unsubscribe.ts";
import { signWiredToken } from "./wired-token.ts";
import { RETAKE_PAGE } from "./wired-retake.ts";
import { lowest3, wiringName } from "./wired-pdf.ts";
import { buildJulyEmail, buildLearnerEmail, type ChildBits, type LearnerEmail } from "./wired-email-learner.ts";
import { claimSendDay, nextCentralMorning, releaseSendDay } from "./send-day-guard.ts";
import { buildTxEmail, SITE as TX_SITE, type TxEmail } from "./wired-email-tx.ts";
import { observerCode } from "./wired-raters.ts";
import { quizYear } from "./wired-engine.ts";
import { everPilot, nextStep, PILOT_TESTER_SKIPS, selectedPilot, testerKids } from "./wired-pilot.ts";
import { notifyFounder } from "./lulu-fulfillment.ts";
import { classifyResendResponse } from "./resend-idempotency.ts";
import { PILOT_STEP_KINDS, sendPilotStep } from "./wired-pilot-step-email.ts";

/**
 * Resend's answer for a keyed send. A 409 invalid_idempotent_request means Resend already took this key in
 * the last 24 hours with a different body (every PDF render differs by a few bytes): the email went out, so
 * the row is marked sent, never retried into a false "did NOT go out" alert. A 409 concurrent_idempotent_requests
 * means another run is sending it right now: put the row back and let that run finish. Anything else throws.
 */
async function readResend(res: Response): Promise<{ id?: string; inFlight?: boolean; alreadySent?: boolean }> {
  const text = await res.text().catch(() => "");
  const outcome = classifyResendResponse(res.status, text);
  if (outcome === "in_flight") return { inFlight: true };
  if (outcome === "already_sent") return { alreadySent: true };
  if (outcome === "refused") throw new Error(`Resend ${res.status}: ${text.slice(0, 300)}`);
  try { return { id: (JSON.parse(text) as { id?: string }).id }; } catch { return {}; }
}

export const EMAILS_PER_RUN = 3;
const MAX_TRIES = 5;

interface QueueRow {
  id: string; family_id: string | null; email: string; child_id: string | null; observer_id?: string | null; kind: string; position: number | null;
  retry_count: number; created_at: string;
}

function b64(bytes: Uint8Array): string {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

export interface EmailDrainOptions {
  resendKey: string;
  from: string;
  replyTo: string;
  emailId?: string;          // one row (Lane 2 checks)
  dryRun?: boolean;          // build everything, send nothing, put the row back
  testTo?: string;           // send the real email to this inbox only (founder test), put the row back
}

export async function drainEmailQueue(db: Db, o: EmailDrainOptions): Promise<Record<string, unknown>> {
  const now = new Date().toISOString();
  const one = o.emailId && /^[0-9a-f-]{36}$/i.test(o.emailId) ? `id=eq.${o.emailId}&` : "";
  // A founder test send of one row may re-send an email that already went out (nothing is marked).
  const testOne = !!(o.testTo && one);
  const due = testOne ? "" : `sent_at=is.null&failed_at=is.null&skipped_reason=is.null&scheduled_for=lte.${encodeURIComponent(now)}&retry_count=lt.${MAX_TRIES}&`;
  const rows = await pg<QueueRow[]>(db,
    `wired_email_queue?${one}${due}` +
    `&select=id,family_id,email,child_id,observer_id,kind,position,retry_count,created_at&order=scheduled_for.asc&limit=${one ? 1 : EMAILS_PER_RUN}`);
  const out = { emails_found: rows?.length ?? 0, sent: 0, skipped: 0, deferred: 0, failed: 0, details: [] as unknown[] };

  for (const row of rows ?? []) {
    // Claim: only one runner wins this try (a founder test of a sent row claims without the sent check).
    const claimed = await pg<QueueRow[]>(db, `wired_email_queue?id=eq.${row.id}&retry_count=eq.${row.retry_count}${testOne ? "" : "&sent_at=is.null"}`, {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ retry_count: row.retry_count + 1 }),
    });
    if (!claimed?.length) continue;
    const putBack = () => pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ retry_count: row.retry_count }) });
    const skip = async (reason: string) => {
      await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ skipped_reason: reason }) });
      out.skipped++; out.details.push({ id: row.id, skipped: reason });
    };
    if (TX_KINDS.has(row.kind)) {
      await sendTransactional(db, o, row, out, putBack, skip, testOne);
      continue;
    }
    // 2026-12-03 (section 11, approved 12/2 20:58 CT): a tester's "Survey 3 is open" / "30-day retake" email.
    if (PILOT_STEP_KINDS.has(row.kind)) {
      await sendPilotStep(db, o, row, out, putBack, skip, testOne);
      continue;
    }
    if (!(row.kind === "drip" && row.position === 1)) {
      await sendLearner(db, o, row, out, putBack, skip, testOne);
      continue;
    }
    try {
      if (!row.family_id || !row.child_id) { await skip("no_family_or_child"); continue; }
      const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
        method: "POST", body: JSON.stringify({ p_email: row.email, p_list: "learner", p_queued_at: row.created_at }),
      });
      if (blocked === true && !o.testTo) { await skip("suppressed"); continue; }
      const kid = (await pg<{ unlocked_via: string | null }[]>(db, `wired_children?id=eq.${row.child_id}&removed_at=is.null&select=unlocked_via&limit=1`))?.[0];
      if (!kid || kid.unlocked_via === null) { await skip("child_locked_or_removed"); continue; }

      const job: PdfJob = { id: row.id, family_id: row.family_id, child_id: row.child_id, order_id: null, buyer_id: null, kind: "free", quiz_year: 0, attempts: 0, status: "queued" };
      const loaded = await loadBlueprintData(db, job);
      const child = loaded.children[0];
      const pdf = await renderJob(job, loaded);
      if (pdf.bytes.length > 3 * 1024 * 1024) throw new Error(`free PDF is ${pdf.bytes.length} bytes, over the 3 MB budget`);
      const token = await signWiredToken({ familyId: row.family_id, purpose: "results" });
      const surveyOneFor = await pilotSurveyOneChild(db, row.email, row.family_id);
      const mail = buildEmailOne({ childId: row.child_id, firstName: loaded.firstName, nickname: child.nickname, top3: child.top3.slice(0, 3).map(wiringName), resultsToken: token, surveyOneFor, headline: child.headline, renaissance: child.renaissance });
      if (o.dryRun) {
        await putBack();
        out.details.push({ id: row.id, dry_run: true, subject: mail.subject, bytes: pdf.bytes.length, pages: pdf.pages, filename: pdf.filename });
        continue;
      }
      const to = o.testTo || row.email;
      const { html, headers: unsubHeaders } = await applyUnsub(mail.html, to, "learner");
      const { html: text } = await applyUnsub(mail.text, to, "learner");
      if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-email-${o.testTo ? "test-" : ""}${row.id}` },
        body: JSON.stringify({
          from: o.from, reply_to: o.replyTo, to: [to], subject: mail.subject, html, text, headers: unsubHeaders,
          attachments: [{ filename: pdf.filename, content: b64(pdf.bytes) }],
          tags: [{ name: "category", value: "wired_email_1" }],
        }),
      });
      const sent = await readResend(res);
      if (sent.inFlight) { await putBack(); out.details.push({ id: row.id, in_flight: true }); continue; }
      if (o.testTo) {
        await putBack();
        out.details.push({ id: row.id, test_send: true, bytes: pdf.bytes.length });
        continue;
      }
      await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_at: new Date().toISOString(), resend_id: sent.id ?? null }) });
      out.sent++; out.details.push({ id: row.id, sent: true });
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 400);
      const final = row.retry_count + 1 >= MAX_TRIES;
      console.error(`wired email ${row.id} try ${row.retry_count + 1} failed${final ? " (giving up)" : ""}: ${msg}`);
      out.failed++; out.details.push({ id: row.id, error: msg });
      if (o.dryRun || o.testTo) { await putBack(); continue; }
      if (final) {
        await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ failed_at: new Date().toISOString() }) });
        await notifyFounder("Wired quiz results email did NOT go out", [
          "A family finished the Fearfully & Wonderfully Wired quiz, but their results email (with the free PDF) failed 5 times.",
          "", `Queue row: ${row.id}`, `Why: ${msg}`, "",
          "Their results are still on the results page. Ask Claude (Lane 2) to resend it.",
        ].join("\n"));
      }
    }
  }
  return out;
}

// ── W8b: learner emails 2-10 + July ─────────────────────────────────────────

const SITE = "https://edeninstitute.health";
/** Her ranking codes in plain words, said back to her (em-7: "You told me what matters most to you right now: ..."). */
const PRIORITY_WORDS: Record<string, (nick: string) => string> = {
  wiring: (n) => `a great fit for how God wired ${n}`,
  budget: () => "staying within your budget",
  prep: () => "open-and-go, with little prep for you",
  siblings: () => "teaching several of your kids together",
};
/**
 * 2026-11-30 (approved 18:48 CT): em-1's tester version goes to a SELECTED tester whose next step is Survey 1.
 * Returns the nickname of the child Survey 1 will unlock, which for a second child's em-1 is NOT the child the email
 * is about (2026-12-22); null = the usual em-1. A failed check sends the usual em-1, never holds her results.
 */
export async function pilotSurveyOneChild(db: Db, email: string, familyId: string): Promise<string | null> {
  try {
    if (!(await selectedPilot(db, email))) return null;
    const first = (await testerKids(db, familyId))[0];
    return first && (await nextStep(db, familyId, first.id)).next === "ux" ? first.nickname : null;
  } catch (err) {
    console.error("wired em-1: tester check failed, usual email sent", familyId, err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Answer 35: email 9 waits for 3+ real, Camila-approved pilot quotes (and is not queued until then). */
export const PILOT_QUOTES_READY = false;
/** 2026-11-22: the learner emails a selected pilot tester never gets (lives in wired-pilot.ts since 2026-12-03). */
export { PILOT_TESTER_SKIPS };
/** em-4: a REAL Blueprint Math page per top wiring (scripts/wired/render_em4_pages.ts), hosted on the site. Never AI. */
export const EM4_IMAGE = (wiring: string) => `${SITE}/email/wired/blueprint-math-${wiring}.png`;
const gradeWord = (g: number) => (g <= 0 ? "K" : String(g));

type Out = { sent: number; skipped: number; deferred: number; failed: number; details: unknown[] };

export async function buildLearner(db: Db, row: QueueRow, now: Date = new Date()): Promise<{ mail: LearnerEmail } | { skip: string }> {
  if (!row.family_id) return { skip: "no_family" };
  // A data deletion hard-deletes the family (and cascades its queue rows), so a missing row = deleted.
  const fam = (await pg<{ first_name: string | null; email: string }[]>(db, `wired_families?id=eq.${row.family_id}&select=first_name,email&limit=1`))?.[0];
  if (!fam) return { skip: "family_deleted" };
  const token = await signWiredToken({ familyId: row.family_id, purpose: "results" });

  if (row.kind === "july") {
    const kids = await pg<{ id: string; nickname: string; grade: number }[]>(db,
      `wired_children?family_id=eq.${row.family_id}&removed_at=is.null&unlocked_via=not.is.null&select=id,nickname,grade&order=created_at.asc`);
    const thisYear = quizYear(now);
    const children: ChildBits[] = [];
    for (const k of kids ?? []) {
      const last = (await pg<{ quiz_year: number }[]>(db, `wired_results?child_id=eq.${k.id}&select=quiz_year&order=quiz_year.desc&limit=1`))?.[0];
      if (!last || last.quiz_year >= thisYear) continue; // never quizzed, or already retested this quiz year
      const next = k.grade + (thisYear - last.quiz_year);
      if (next > 12) continue; // graduated
      // Her retake link: signed (family + child), to the private /wired/retake page, which fills in the nickname
      // and this assumed grade for her to confirm or fix (_shared/wired-retake.ts). No child data in the URL.
      const retake = await signWiredToken({ familyId: row.family_id, purpose: "retake", childId: k.id });
      children.push({ nickname: k.nickname, topId: "", nextGrade: gradeWord(next), retakeUrl: `${RETAKE_PAGE}?r=${retake}` });
    }
    if (!children.length) return { skip: "no_child_due_retest" };
    const key = row.position === 2 ? "em-july15" : "em-july1";
    return { mail: buildJulyEmail(key, { firstName: fam.first_name, child: children[0], children, resultsToken: token }) };
  }

  const pos = row.position ?? 0;
  if (pos === 9 && !PILOT_QUOTES_READY) return { skip: "pilot_quotes_pending" };
  if (pos < 2 || pos > 10) return { skip: "unknown_position" };
  if (!row.child_id) return { skip: "no_child" };
  const kid = (await pg<{ unlocked_via: string | null }[]>(db, `wired_children?id=eq.${row.child_id}&removed_at=is.null&select=unlocked_via&limit=1`))?.[0];
  if (!kid || kid.unlocked_via === null) return { skip: "child_locked_or_removed" };
  if (pos === 4 && (kid.unlocked_via === "blueprint" || kid.unlocked_via === "family_map" || kid.unlocked_via === "pilot")) return { skip: "already_has_blueprint" };
  // 2026-11-22, Camila (tap via Lane NP 09:08, "Skip the 3 sales emails"): a selected pilot tester gets the content
  // emails (2, 3, 5, 7, 8) but never the sales emails 4, 6 and 10 (buying is closed for testers). Skip, not delay.
  if (PILOT_TESTER_SKIPS.has(pos) && (await everPilot(db, fam.email ?? ""))) return { skip: "pilot_tester_no_sales" };

  const job: PdfJob = { id: row.id, family_id: row.family_id, child_id: row.child_id, order_id: null, buyer_id: null, kind: "free", quiz_year: 0, attempts: 0, status: "queued" };
  const loaded = await loadBlueprintData(db, job);
  const child = loaded.children[0];
  const topId = child.top3[0];
  const key = `em-${pos}` as Parameters<typeof buildLearnerEmail>[0];
  const input: Parameters<typeof buildLearnerEmail>[1] = {
    firstName: loaded.firstName, resultsToken: token, childId: row.child_id,
    child: { nickname: child.nickname, topId, lowest3: lowest3(child.scores) },
  };
  if (pos === 4) input.blueprintPageImageUrl = EM4_IMAGE(topId);
  if (pos === 6) {
    const mom = (await pg<{ family_answers: { kids?: string } | null }[]>(db,
      `wired_sessions?child_id=eq.${row.child_id}&rater_role=eq.mom&completed_at=not.is.null&select=family_answers&order=completed_at.desc&limit=1`))?.[0];
    input.kids = mom?.family_answers?.kids === "1" ? 1 : 2;
    // A Blueprint bought this quiz year (and no Family Map yet): the $28 line instead of "$47 for up to 5 kids"
    // (approved 2026-11-21), on the same gate create-checkout uses for the upgrade.
    input.blueprintNickname = (await familyMapUpgradeFor(db, row.family_id, now))?.blueprint_nickname ?? null;
  }
  if (pos === 7) {
    // The top match by her own ranking (loadBlueprintData ranks with her saved priorities and filters).
    const m = child.matches[0];
    if (!m?.link) return { skip: "no_match_with_link" };
    const prefs = (await pg<{ priority_ranking: string[] | null }[]>(db, `wired_family_prefs?family_id=eq.${row.family_id}&select=priority_ranking&limit=1`))?.[0];
    const snap = (await pg<{ matches_snapshot: { ranking?: string[] } | null }[]>(db, `wired_results?child_id=eq.${row.child_id}&select=matches_snapshot&order=quiz_year.desc&limit=1`))?.[0];
    // Her saved ranking, else the one she gave in the quiz (results snapshot), else the default order.
    const first = (prefs?.priority_ranking ?? snap?.matches_snapshot?.ranking ?? [])[0] ?? "wiring";
    const cur = (await pg<{ mom_pros: string[] | null }[]>(db, `wired_curricula?name=eq.${encodeURIComponent(m.name)}&approved=eq.true&select=mom_pros&limit=1`))?.[0];
    input.match = {
      name: m.name, reason: m.because.join(" · "), line: cur?.mom_pros?.[0] ?? "", url: m.link, isAffiliate: m.isAffiliate,
      priority: (PRIORITY_WORDS[first] ?? PRIORITY_WORDS.wiring)(child.nickname),
    };
  }
  return { mail: buildLearnerEmail(key, input) };
}

async function sendLearner(
  db: Db, o: EmailDrainOptions, row: QueueRow, out: Out,
  putBack: () => Promise<unknown>, skip: (reason: string) => Promise<void>, testOne: boolean,
): Promise<void> {
  let claimed = false;
  try {
    const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
      method: "POST", body: JSON.stringify({ p_email: row.email, p_list: "learner", p_queued_at: row.created_at }),
    });
    if (blocked === true && !o.testTo) { await skip("suppressed"); return; }
    const built = await buildLearner(db, row);
    if ("skip" in built) {
      if (o.dryRun || o.testTo) { await putBack(); out.details.push({ id: row.id, would_skip: built.skip }); return; }
      await skip(built.skip); return;
    }
    const mail = built.mail;
    if (o.dryRun) {
      await putBack();
      out.details.push({ id: row.id, dry_run: true, kind: row.kind, position: row.position, subject: mail.subject });
      return;
    }
    // One Eden nurture email a day (answer 5). Founder test sends never claim the day.
    if (!o.testTo) {
      const c = await claimSendDay({ url: db.url, key: db.key }, row.email, "wired_email_queue", row.id);
      if (c === "taken") {
        await pg(db, `wired_email_queue?id=eq.${row.id}`, {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ retry_count: row.retry_count, scheduled_for: nextCentralMorning(new Date()).toISOString() }),
        });
        out.deferred++; out.details.push({ id: row.id, deferred: "already_had_an_eden_email_today" });
        return;
      }
      claimed = c === "claimed";
    }
    const to = o.testTo || row.email;
    const { html, headers: unsubHeaders } = await applyUnsub(mail.html, to, "learner");
    const { html: text } = await applyUnsub(mail.text, to, "learner");
    if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
    const tag = row.kind === "july" ? `wired_july_${row.position === 2 ? 15 : 1}` : `wired_email_${row.position}`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-email-${o.testTo ? "test-" : ""}${row.id}` },
      body: JSON.stringify({ from: o.from, reply_to: o.replyTo, to: [to], subject: mail.subject, html, text, headers: unsubHeaders, tags: [{ name: "category", value: tag }] }),
    });
    const sent = await readResend(res);
    if (sent.inFlight) { await putBack(); out.details.push({ id: row.id, in_flight: true }); return; }
    if (o.testTo) { await putBack(); out.details.push({ id: row.id, test_send: true, subject: mail.subject }); return; }
    claimed = false; // it went out: today stays claimed
    await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_at: new Date().toISOString(), resend_id: sent.id ?? null }) });
    out.sent++; out.details.push({ id: row.id, sent: true });
  } catch (err) {
    if (claimed) await releaseSendDay({ url: db.url, key: db.key }, row.id);
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    const final = row.retry_count + 1 >= MAX_TRIES;
    console.error(`wired email ${row.id} (${row.kind} ${row.position}) try ${row.retry_count + 1} failed${final ? " (giving up)" : ""}: ${msg}`);
    out.failed++; out.details.push({ id: row.id, error: msg });
    if (o.dryRun || o.testTo || testOne) { await putBack(); return; }
    if (final) {
      await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ failed_at: new Date().toISOString() }) });
      await notifyFounder("A Wired quiz follow-up email did NOT go out", [
        `A learner email (${row.kind} ${row.position}) failed 5 times and was given up.`, "",
        `Queue row: ${row.id}`, `Why: ${msg}`, "", "Nothing else is affected. Ask Claude (Lane 2) to look at it.",
      ].join("\n"));
    }
  }
}

// ── W9: transactional emails (never held by the one-a-day guard) ─────────────
// 2026-11-21: em-update carries the approved pilot footer for a tester's child (unlocked_via 'pilot'), and a
// pdf_update row with no child and no observer is the complete Family Map after her own questions
// (buildFamilyMapUpdate, below).

const TX_KINDS = new Set(["observer_invite", "observer_reminder", "teen_ready", "pdf_update"]);
/** Her label in a sentence ("[Role] just shared how they see Lily"); the email capitalises a sentence start. */
const ROLE_WORDS: Record<string, string> = {
  "Dad": "Dad", "Grandparent": "a grandparent", "Co-op teacher": "a co-op teacher", "Tutor": "a tutor",
  "Other family member": "a family member", "Other": "someone you invited",
};

/** How long a complete-map email waits when the family's first Family Map is still being built. */
export const FAMILY_MAP_UPDATE_WAIT_MINUTES = 10;

/**
 * 2026-11-21 (the "Your own questions" box, approved "Build it, as written"): the complete Family Map after she
 * answers her own questions. Queued once by wired-submit (queueFamilyMapUpdate) as a pdf_update row with no child
 * and no observer, so it rides the transactional rail (never held by the one-a-day guard, like every updated PDF).
 * Re-renders the family's Family Map (same children: the job's order, or the pilot unlock) with her pages, and sends
 * it with its own approved email (`em-familymap-complete`, Camila 2026-11-21 ~4:28 PM CT, "Use as written": the same
 * lines for paid and pilot, no button; the pilot footer for a pilot Family Map).
 *   - no Family Map job, or no answers of hers -> skip;
 *   - the first Family Map is still queued / building -> wait (its own build may already carry her pages);
 *   - the first Family Map was built after her answers (same quiz year) -> skip: it already had her pages.
 */
export async function buildFamilyMapUpdate(db: Db, familyId: string): Promise<
  { mail: { subject: string; html: string; text: string }; attachment: { filename: string; content: string } } | { skip: string } | { wait: true }
> {
  const job = (await pg<(PdfJob & { claimed_at: string | null })[]>(db,
    `wired_pdf_jobs?family_id=eq.${familyId}&kind=eq.family_map&select=id,family_id,child_id,order_id,buyer_id,kind,quiz_year,attempts,status,claimed_at&order=created_at.desc&limit=1`))?.[0];
  if (!job) return { skip: "no_family_map" };
  const own = (await pg<{ quiz_year: number; computed_at: string }[]>(db,
    `wired_family_results?family_id=eq.${familyId}&select=quiz_year,computed_at&order=quiz_year.desc&limit=1`))?.[0];
  if (!own) return { skip: "no_own_answers" };
  if (job.status === "queued" || job.status === "building") return { wait: true };
  if (job.status === "sent" && job.quiz_year === own.quiz_year && job.claimed_at && Date.parse(job.claimed_at) >= Date.parse(own.computed_at)) {
    return { skip: "family_map_had_her_pages" };
  }
  const render: PdfJob = { ...job, quiz_year: own.quiz_year };
  const loaded = await loadBlueprintData(db, render);
  if (!loaded.mom) throw new Error("her own answers could not be read for her Family Map pages");
  const pdf = await renderJob(render, loaded);
  if (pdf.bytes.length > 3 * 1024 * 1024) throw new Error(`Family Map PDF is ${pdf.bytes.length} bytes, over the 3 MB budget`);
  const mail = buildCompleteMapEmail({ firstName: loaded.firstName, pilot: isPilotJob(job) });
  return { mail, attachment: { filename: pdf.filename, content: b64(pdf.bytes) } };
}

async function sendTransactional(
  db: Db, o: EmailDrainOptions, row: QueueRow & { observer_id?: string | null }, out: Out,
  putBack: () => Promise<unknown>, skip: (reason: string) => Promise<void>, testOne: boolean,
): Promise<void> {
  try {
    // A pdf_update with no child and no observer = the complete Family Map after her own answers.
    const familyMapUpdate = row.kind === "pdf_update" && !row.child_id && !row.observer_id;
    if (!row.family_id || (!row.child_id && !familyMapUpdate)) { await skip("no_family_or_child"); return; }
    const forMom = row.kind === "teen_ready" || row.kind === "pdf_update";
    // Mom's teen email carries the learner unsubscribe (its approved footer); every one of these still
    // respects a hard bounce or a spam complaint. Observers are on no list.
    const blocked = await pg<boolean>(db, "rpc/email_send_blocked", {
      method: "POST", body: JSON.stringify({ p_email: row.email, p_list: row.kind === "teen_ready" ? "learner" : "transactional", p_queued_at: row.created_at }),
    });
    if (blocked === true && !o.testTo) { await skip("suppressed"); return; }
    const fam = (await pg<{ first_name: string | null }[]>(db, `wired_families?id=eq.${row.family_id}&select=first_name&limit=1`))?.[0];
    if (!fam) { await skip("family_deleted"); return; }

    let mail: Pick<TxEmail, "subject" | "html" | "text" | "unsubscribe">;
    let attachment: { filename: string; content: string } | null = null;
    if (familyMapUpdate) {
      const built = await buildFamilyMapUpdate(db, row.family_id);
      if ("wait" in built) {
        if (o.dryRun || o.testTo || testOne) { await putBack(); out.details.push({ id: row.id, would_wait: "family_map_still_building" }); return; }
        await pg(db, `wired_email_queue?id=eq.${row.id}`, {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ retry_count: row.retry_count, scheduled_for: new Date(Date.now() + FAMILY_MAP_UPDATE_WAIT_MINUTES * 60_000).toISOString() }),
        });
        out.deferred++; out.details.push({ id: row.id, deferred: "family_map_still_building" });
        return;
      }
      if ("skip" in built) {
        if (o.dryRun || o.testTo || testOne) { await putBack(); out.details.push({ id: row.id, would_skip: built.skip }); return; }
        await skip(built.skip); return;
      }
      mail = { ...built.mail, unsubscribe: false };
      attachment = built.attachment;
    } else {
      const kid = (await pg<{ nickname: string; unlocked_via: string | null }[]>(db, `wired_children?id=eq.${row.child_id}&removed_at=is.null&select=nickname,unlocked_via&limit=1`))?.[0];
      if (!kid) { await skip("child_removed"); return; }
      if (!forMom) {
        const obs = row.observer_id ? (await pg<{ id: string; email: string | null; label: string | null; removed_at: string | null; last_completed_quiz_year: number | null; quiz_year: number | null; token_expires_at: string | null }[]>(db,
          `wired_observers?id=eq.${row.observer_id}&select=id,email,label,removed_at,last_completed_quiz_year,quiz_year,token_expires_at&limit=1`))?.[0] : undefined;
        if (!obs || obs.removed_at || !obs.email) { await skip("observer_removed"); return; }
        if (row.kind === "observer_reminder" && obs.last_completed_quiz_year !== null && obs.last_completed_quiz_year >= (obs.quiz_year ?? 0)) { await skip("observer_answered"); return; }
        if (obs.token_expires_at && Date.parse(obs.token_expires_at) <= Date.now()) { await skip("observer_link_expired"); return; }
        const code = await observerCode(obs.id);
        mail = buildTxEmail(row.kind === "observer_invite" ? "em-obs-invite" : "em-obs-reminder", {
          firstName: fam.first_name, nickname: kid.nickname, buttonUrl: `${TX_SITE}/wired/observer?c=${code}`,
        });
      } else {
        const token = await signWiredToken({ familyId: row.family_id, purpose: "results" });
        let role: string | undefined;
        if (row.kind === "pdf_update" && row.observer_id) {
          role = (await pg<{ label: string | null }[]>(db, `wired_observers?id=eq.${row.observer_id}&select=label&limit=1`))?.[0]?.label ?? undefined;
        }
        mail = buildTxEmail(row.kind === "teen_ready" ? "em-teen" : "em-update", {
          firstName: fam.first_name, nickname: kid.nickname, role: role ? ROLE_WORDS[role] ?? "someone you invited" : undefined,
          buttonUrl: `${TX_SITE}/wired/results?t=${encodeURIComponent(token)}`, childId: row.child_id,
          // em-update for a tester's child (unlocked through the pilot): the approved pilot footer (2026-11-21).
          pilot: row.kind === "pdf_update" && kid.unlocked_via === "pilot",
        });
        // The updated Blueprint (with every view blended in) when she has one for this child (answer 4: built at
        // send time, attached, never stored).
        if (kid.unlocked_via === "blueprint" || kid.unlocked_via === "family_map" || kid.unlocked_via === "pilot") {
          const job: PdfJob = { id: row.id, family_id: row.family_id, child_id: row.child_id, order_id: null, buyer_id: null, kind: "blueprint", quiz_year: 0, attempts: 0, status: "queued" };
          const pdf = await renderJob(job, await loadBlueprintData(db, job));
          if (pdf.bytes.length > 3 * 1024 * 1024) throw new Error(`Blueprint PDF is ${pdf.bytes.length} bytes, over the 3 MB budget`);
          attachment = { filename: pdf.filename, content: b64(pdf.bytes) };
        } else if (row.kind === "pdf_update") {
          await skip("no_blueprint_to_update"); return;
        }
      }
    }
    if (o.dryRun) { await putBack(); out.details.push({ id: row.id, dry_run: true, kind: row.kind, subject: mail.subject, attachment: !!attachment }); return; }

    const to = o.testTo || row.email;
    let html = mail.html, text = mail.text, headers: Record<string, string> | undefined;
    if (mail.unsubscribe) {
      const u = await applyUnsub(mail.html, to, "learner");
      html = u.html; headers = u.headers;
      text = (await applyUnsub(mail.text, to, "learner")).html;
    }
    if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-email-${o.testTo ? "test-" : ""}${row.id}` },
      body: JSON.stringify({
        from: o.from, reply_to: o.replyTo, to: [to], subject: mail.subject, html, text, ...(headers ? { headers } : {}),
        ...(attachment ? { attachments: [attachment] } : {}), tags: [{ name: "category", value: familyMapUpdate ? "wired_family_map_update" : `wired_${row.kind}` }],
      }),
    });
    const sent = await readResend(res);
    if (sent.inFlight) { await putBack(); out.details.push({ id: row.id, in_flight: true }); return; }
    if (o.testTo) { await putBack(); out.details.push({ id: row.id, test_send: true, subject: mail.subject, attachment: !!attachment }); return; }
    await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_at: new Date().toISOString(), resend_id: sent.id ?? null }) });
    if (row.kind === "observer_reminder" && row.observer_id) {
      await pg(db, `wired_observers?id=eq.${row.observer_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ reminder_sent_at: new Date().toISOString() }) });
    }
    out.sent++; out.details.push({ id: row.id, sent: true });
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    const final = row.retry_count + 1 >= MAX_TRIES;
    console.error(`wired email ${row.id} (${row.kind}) try ${row.retry_count + 1} failed${final ? " (giving up)" : ""}: ${msg}`);
    out.failed++; out.details.push({ id: row.id, error: msg });
    if (o.dryRun || o.testTo || testOne) { await putBack(); return; }
    if (final) {
      await pg(db, `wired_email_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ failed_at: new Date().toISOString() }) });
      await notifyFounder("A Wired quiz email did NOT go out", [
        `A ${row.kind.replace(/_/g, " ")} email failed 5 times and was given up.`, "",
        `Queue row: ${row.id}`, `Why: ${msg}`, "", "Ask Claude (Lane 2) to look at it.",
      ].join("\n"));
    }
  }
}
