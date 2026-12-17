// wired-kid: [Nickname]'s turn (Wired quiz v2, 2026-12-09; Wired_Quiz_v2_Redesign.md "Build spec for Lane 2" item 6).
// Public POST, DARK until WIRED_ENABLED (the same access gate as wired-results), by her results token.
// verify_jwt = false (config.toml).
//
//   {action: 'bank', token, child_id}               the 9 "Would you rather...?" rounds, no scoring keys
//   {action: 'submit', token, child_id, picks, started_at?}
//
// Only for her own unlocked child in grades 3-5 whose quiz she finished this quiz year, once per quiz year. Mom reads
// the choices aloud and taps the child's pick on her own device (approved privacy wording, 12/9 19:12). Stored as its
// own wired_sessions row (rater_role 'child_via_parent', bank 'g35-kid-v1'): never blended, never in the PDF blend
// note; the results page shows it beside her own results. Only the picks are stored, with the family's results.

import { quizYear, AnswerError } from '../_shared/wired-engine.ts';
import { cleanStartedAt } from '../_shared/wired-submit-core.ts';
import { type Db, pg } from '../_shared/wired-submit-flow.ts';
import { KID_ROLE, type KidBank, kidTurnOpen, publicKidBank, scoreKidTurn } from '../_shared/wired-v2.ts';
import { verifyWiredToken } from '../_shared/wired-token.ts';
import { grantCovers } from '../_shared/wired-link-scope.ts';
import { wiredJson } from '../_shared/wired-gate.ts';
import { wiredAccess } from '../_shared/wired-pilot-pass.ts';

export const KID_BANK_VERSION = 'g35-kid-v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const access = await wiredAccess(req);
  if (!access.ok) return access.response;
  // Its own switch (WIRED_KID_TURN_OPEN): off until the privacy check is done and Camila says go.
  if (!kidTurnOpen()) return wiredJson(404, { error: 'not_available' });
  if (req.method !== 'POST') return wiredJson(405, { error: 'method_not_allowed' });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return wiredJson(400, { error: 'body must be JSON' });
  }
  let grant;
  try {
    grant = await verifyWiredToken(body?.token, 'results');
  } catch (err) {
    console.error('wired-kid: token secret problem:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'server_misconfigured' });
  }
  if (!grant) return wiredJson(401, { error: 'invalid_or_expired_link' });
  const childId = typeof body.child_id === 'string' && UUID_RE.test(body.child_id) ? body.child_id : null;
  if (!childId) return wiredJson(400, { error: 'child_id is required' });
  // 2026-12-15: a one-child link opens only its own child (_shared/wired-link-scope.ts).
  if (!grantCovers(grant, childId)) return wiredJson(404, { error: 'not_available' });

  const db: Db = { url: Deno.env.get('SUPABASE_URL') ?? '', key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '' };
  try {
    const kid = (await pg<{ id: string; grade: number; unlocked_via: string | null }[]>(db,
      `wired_children?id=eq.${childId}&family_id=eq.${grant.familyId}&removed_at=is.null&select=id,grade,unlocked_via&limit=1`))?.[0];
    if (!kid || kid.unlocked_via === null || kid.grade < 3 || kid.grade > 5) return wiredJson(404, { error: 'not_available' });
    const year = quizYear();
    const ses = (await pg<{ rater_role: string }[]>(db,
      `wired_sessions?child_id=eq.${childId}&family_id=eq.${grant.familyId}&quiz_year=eq.${year}&completed_at=not.is.null&is_pilot_retake=eq.false&rater_role=in.(mom,${KID_ROLE})&select=rater_role`)) ?? [];
    if (!ses.some((s) => s.rater_role === 'mom')) return wiredJson(404, { error: 'not_available' });
    if (ses.some((s) => s.rater_role === KID_ROLE)) return wiredJson(409, { error: 'already_completed' });
    const bank = (await pg<{ bank: KidBank }[]>(db, `wired_question_banks?version=eq.${KID_BANK_VERSION}&select=bank&limit=1`))?.[0]?.bank;
    if (!bank) return wiredJson(500, { error: 'no_kid_bank' });

    if (body.action === 'bank') return wiredJson(200, publicKidBank(bank));
    if (body.action !== 'submit') return wiredJson(400, { error: 'action must be bank or submit' });

    const picks = body.picks && typeof body.picks === 'object' ? body.picks as Record<string, string> : null;
    let result;
    try {
      if (!picks || Object.values(picks).some((v) => typeof v !== 'string' || v.length > 40)) throw new AnswerError('picks are required');
      result = scoreKidTurn(bank, picks);
    } catch (err) {
      if (err instanceof AnswerError) return wiredJson(400, { error: 'invalid', message: err.message });
      throw err;
    }
    const res = await fetch(`${db.url}/rest/v1/wired_sessions`, {
      method: 'POST',
      headers: { apikey: db.key, Authorization: `Bearer ${db.key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({
        family_id: grant.familyId, child_id: childId, rater_role: KID_ROLE, bank_version: KID_BANK_VERSION, quiz_year: year,
        grade_at_quiz: kid.grade, raw_answers: { picks }, scores: result.scores, top3: result.top3, renaissance: false,
        engine_version: 'wired-kid-1', started_at: cleanStartedAt(body.started_at), completed_at: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    // The one-per-rater-per-year unique index: a second tab's submit lands here.
    if (res.status === 409) return wiredJson(409, { error: 'already_completed' });
    if (!res.ok) throw new Error(`wired_sessions insert ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return wiredJson(200, { status: 'ok', top3: result.top3 });
  } catch (err) {
    console.error('wired-kid:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'could_not_save' });
  }
});
