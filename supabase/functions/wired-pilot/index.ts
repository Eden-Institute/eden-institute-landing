// wired-pilot: the Wired quiz pilot (W12; spec section 13, answers 11, 33). Public POST, verify_jwt = false.
// DARK twice over: the quiz gate (WIRED_ENABLED or the preview pass, wired-gate.ts) AND the pilot switch
// (secret WIRED_PILOT_OPEN = "true", turned on only after Camila approves the pilot launch). With the switch off
// every action answers 404 { error: "pilot_closed" } unless the request carries the preview pass.
//
//   {action: 'apply', ...form}                 the approved application (one per email; a re-send updates it
//                                              while it is still 'applied'). Rate limited 10 per IP an hour.
//                                              Since 2026-12-12 a NEW applicant with room in her group is picked at
//                                              once: {picked: true}, and her quiz link is EMAILED at once (applyToPilot, _shared/wired-pilot.ts).
//   Since the public launch (WIRED_ENABLED = "true"), sign-ups are CLOSED to new addresses: 'apply' answers
//   {ok: true, applications_closed: true} and writes nothing, unless the address is a picked tester (her email again).
//   {action: 'resend', email}                  a picked tester who lost her "You're in" email (the page offers it under
//                                              the closed line): sent again if she has not finished a quiz. The answer is
//                                              the SAME {ok: true} whether or not the address is a tester, so it cannot be
//                                              used to learn who is. Shares apply's 10-per-IP-an-hour limit.
//   {action: 'status', token}                  her pilot state: selected?, each child's ladder step, next survey,
//                                              when it opens, whether the retake quiz is due.
//   {action: 'survey', token, child_id, kind, answers}   records a survey and gives its reward.
//   {action: 'retake', token, child_id, bank_version, answers}   the 30-day retake quiz.
//   {action: 'chapter', token, n: 1 | 4}       a fresh 1-hour link to an unlocked advance chapter (private storage,
//                                              _shared/wired-pilot-chapters.ts). status lists the ready ones.
// Tokens are her results token (family id). Only a SELECTED tester can take surveys or the retake.

import { bumpRateBucket, clientIp } from "../_shared/rate-bucket.ts";
import { applyToPilot, cleanPilotEmail, nextStep, parseApplication, pickedForResend, pilotApplicationsClosed, selectedPilot, submitRetake, submitSurvey, SURVEY_ORDER, surveyOneOnFamilyLink, type SurveyKind, testerKids } from "../_shared/wired-pilot.ts";
import { cleanAnswers, cleanAttribution, cleanStartedAt } from "../_shared/wired-submit-core.ts";
import { type Db, pg } from "../_shared/wired-submit-flow.ts";
import { availableChapters, signChapter, type ChapterNo } from "../_shared/wired-pilot-chapters.ts";
import { resendSelectionEmail } from "../_shared/wired-pilot-email.ts";
import { resendTesterLink } from "../_shared/wired-tester-link.ts";
import { verifyWiredToken } from "../_shared/wired-token.ts";
import { grantCovers } from "../_shared/wired-link-scope.ts";
import { wiredGate, wiredJson, wiredOpen } from "../_shared/wired-gate.ts";
import { pilotSwitchOn, WIRED_PASS_CORS } from "../_shared/wired-pilot-pass.ts";

// The same sender as wired-pdf, which mails every first "You're in".
const FROM = "Camila at The Eden Institute <hello@edeninstitute.health>";
const REPLY_TO = "hello@edeninstitute.health";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pilotOpen(req: Request, env: (k: string) => string | undefined = (k) => Deno.env.get(k)): boolean {
  if (env("WIRED_PILOT_OPEN") === "true") return true;
  // Lane 2's checks: a valid preview pass opens the pilot, judged without the quiz switch.
  return wiredOpen(req, (k) => (k === "WIRED_ENABLED" ? undefined : env(k)));
}

Deno.serve(async (req) => {
  // 2026-11-22 testers-only pilot (founder tap via Lane NP): with the pilot switch ON, this function no longer waits
  // for the quiz switch, so 'apply' is open to anyone with the /wired/pilot link while the quiz stays dark; every
  // other action still needs her results token and a SELECTED application (below). Switch OFF: exactly as before.
  if (req.method === "OPTIONS") return new Response(null, { headers: WIRED_PASS_CORS });
  if (!pilotSwitchOn()) {
    const gate = wiredGate(req);
    if (gate) return gate;
  }
  if (req.method !== "POST") return wiredJson(405, { error: "method_not_allowed" });
  if (!pilotOpen(req)) return wiredJson(404, { error: "pilot_closed" });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return wiredJson(400, { error: "body must be JSON" });
  }
  const db: Db = { url: Deno.env.get("SUPABASE_URL") ?? "", key: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "" };

  try {
    if (body.action === "resend") {
      const ip = clientIp(req);
      const n = ip ? await bumpRateBucket({ supabaseUrl: db.url, serviceKey: db.key, key: `wired_pilot:ip:${ip}`, windowSeconds: 3600 }) : null;
      if ((n ?? 0) > 10) return wiredJson(429, { error: "too_many" });
      const email = cleanPilotEmail(body.email);
      if (!email) return wiredJson(400, { error: "invalid", fields: ["email"] });
      const id = await pickedForResend(db, email);
      if (id) {
        const mail = await resendSelectionEmail(db, id, { resendKey: Deno.env.get("RESEND_API_KEY") ?? "", from: FROM, replyTo: REPLY_TO });
        if (mail === "failed") return wiredJson(502, { error: "try_again" });
      } else {
        // A picked tester who finished a quiz gets her step email again; for anyone else this sends nothing.
        const mail = await resendTesterLink(db, email, { resendKey: Deno.env.get("RESEND_API_KEY") ?? "", from: FROM, replyTo: REPLY_TO });
        if (mail === "failed") return wiredJson(502, { error: "try_again" });
        if (mail === "queued") runInBackground(kickWiredPdf(db));
      }
      return wiredJson(200, { ok: true });
    }

    if (body.action === "apply") {
      const ip = clientIp(req);
      const n = ip ? await bumpRateBucket({ supabaseUrl: db.url, serviceKey: db.key, key: `wired_pilot:ip:${ip}`, windowSeconds: 3600 }) : null;
      if ((n ?? 0) > 10) return wiredJson(429, { error: "too_many" });
      const parsed = parseApplication(body);
      if (!parsed.ok) return wiredJson(400, { error: "invalid", fields: parsed.errors });
      const out = await applyToPilot(db, parsed.value, cleanAttribution(body.attribution), new Date(), { closed: pilotApplicationsClosed() });
      if (out.closed) return wiredJson(200, { ok: true, applications_closed: true });
      // Never her pass: the quiz link goes to her inbox only (see applyToPilot).
      if (out.picked) runInBackground(kickWiredPdf(db));
      if (out.again) {
        const mail = await resendSelectionEmail(db, out.again, { resendKey: Deno.env.get("RESEND_API_KEY") ?? "", from: FROM, replyTo: REPLY_TO });
        if (mail === "failed") return wiredJson(502, { error: "try_again" });
        return wiredJson(200, mail === "none" ? { ok: true } : { ok: true, picked: true, ...(mail === "earlier" ? { sent_earlier: true } : {}) });
      }
      if (out.finished) {
        // She finished a quiz already: her step email goes again. The screen says what it says to anyone.
        const mail = await resendTesterLink(db, parsed.value.email, { resendKey: Deno.env.get("RESEND_API_KEY") ?? "", from: FROM, replyTo: REPLY_TO });
        if (mail === "failed") return wiredJson(502, { error: "try_again" });
        if (mail === "queued") runInBackground(kickWiredPdf(db));
      }
      return wiredJson(200, out.picked ? { ok: true, picked: true } : { ok: true });
    }

    // Closed (launch): anyone who is not a picked tester sees the closed line on /wired/pilot, saved results or not.
    const closed = { selected: false, applications_closed: true } as const;
    const grant = await verifyWiredToken(body.token, "results");
    if (!grant) return body.action === "status" && pilotApplicationsClosed() ? wiredJson(200, closed) : wiredJson(401, { error: "invalid_or_expired_link" });
    const fam = (await pg<{ email: string }[]>(db, `wired_families?id=eq.${grant.familyId}&select=email&limit=1`))?.[0];
    if (!fam) return body.action === "status" && pilotApplicationsClosed() ? wiredJson(200, closed) : wiredJson(404, { error: "not_found" });
    const selected = await selectedPilot(db, fam.email);

    if (body.action === "status") {
      if (!selected) return wiredJson(200, pilotApplicationsClosed() ? closed : { selected: false });
      // 2026-12-15: a one-child link sees its own child only (_shared/wired-link-scope.ts).
      const kids = await testerKids(db, grant.familyId, grant.childId);
      const first = kids[0];
      const chapters = await availableChapters(db, grant.familyId);
      const step = first ? await nextStep(db, grant.familyId, first.id) : { next: "quiz" };
      // 2026-12-23: on a one-child link for a child who is not the family's survey child, Survey 1 is not offered
      // (email 1 names the survey child and carries the family link). The results-page box reads this flag.
      const held = !!first && step.next === "ux" && await surveyOneOnFamilyLink(db, grant.familyId, grant.childId, first.id);
      return wiredJson(200, { selected: true, child: first ?? null, chapters, ...step, ...(held ? { survey_on_family_link: true } : {}) });
    }
    if (!selected) return wiredJson(403, { error: "not_a_selected_tester" });
    if (body.action === "chapter") {
      const n = body.n === 1 || body.n === 4 ? (body.n as ChapterNo) : null;
      if (!n) return wiredJson(400, { error: "n must be 1 or 4" });
      if (!(await availableChapters(db, grant.familyId)).includes(n)) return wiredJson(404, { error: "chapter_not_ready" });
      const url = await signChapter(db, n);
      return url ? wiredJson(200, { url }) : wiredJson(404, { error: "chapter_not_ready" });
    }
    if (typeof body.child_id !== "string" || !UUID_RE.test(body.child_id)) return wiredJson(400, { error: "child_id is required" });
    if (!grantCovers(grant, body.child_id)) return wiredJson(404, { error: "unknown_child" });
    const kid = (await pg<{ id: string }[]>(db, `wired_children?id=eq.${body.child_id}&family_id=eq.${grant.familyId}&removed_at=is.null&select=id&limit=1`))?.[0];
    if (!kid) return wiredJson(404, { error: "unknown_child" });

    if (body.action === "survey") {
      const kind = body.kind as SurveyKind;
      if (!SURVEY_ORDER.includes(kind)) return wiredJson(400, { error: "kind must be ux, accuracy, family_map or retake" });
      const answers = body.answers && typeof body.answers === "object" ? body.answers as Record<string, unknown> : null;
      if (!answers) return wiredJson(400, { error: "answers are required" });
      if (kind === "ux" && await surveyOneOnFamilyLink(db, grant.familyId, grant.childId, kid.id)) return wiredJson(409, { status: "not_yet", reason: "Survey 1 is on the family link" });
      const out = await submitSurvey(db, grant.familyId, kid.id, kind, answers);
      if (out.status === "ok" || out.status === "already") return wiredJson(200, out);
      if (out.status === "not_yet") return wiredJson(409, out);
      return wiredJson(400, out);
    }
    if (body.action === "retake") {
      const answers = cleanAnswers(body.answers);
      if (!answers || typeof body.bank_version !== "string") return wiredJson(400, { error: "answers and bank_version are required" });
      const out = await submitRetake(db, grant.familyId, kid.id, body.bank_version, answers, new Date(), cleanStartedAt(body.started_at));
      return wiredJson(out.status === "ok" || out.status === "already" ? 200 : out.status === "not_yet" ? 409 : 400, out);
    }
    return wiredJson(400, { error: "action must be apply, resend, status, survey or retake" });
  } catch (err) {
    console.error("wired-pilot:", err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: "could_not_save" });
  }
});

function runInBackground(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(p);
  else void p;
}

/** Nudge wired-pdf so her "You're in" email leaves in seconds; its 5-minute cron is the backstop. Never throws. */
async function kickWiredPdf(db: Db): Promise<void> {
  try {
    const res = await fetch(`${db.url}/functions/v1/wired-pdf`, {
      method: "POST", headers: { Authorization: `Bearer ${db.key}`, "Content-Type": "application/json" }, body: "{}",
    });
    if (!res.ok) console.warn(`wired-pilot: wired-pdf kick returned ${res.status}; cron will pick it up`);
  } catch (err) {
    console.warn("wired-pilot: wired-pdf kick failed; cron will pick it up:", err instanceof Error ? err.message : String(err));
  }
}
