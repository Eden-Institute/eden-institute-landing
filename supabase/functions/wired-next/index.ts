// wired-next: the v2 steps between the last how-often answer and the email step (Wired quiz v2, 2026-12-09;
// Wired_Quiz_v2_Redesign.md "Build spec for Lane 2", items 4 + 5). Public POST, DARK until WIRED_ENABLED (the same
// tester gate as wired-bank). verify_jwt = false (config.toml). Stores NOTHING: it scores the answers in memory and
// says what to ask next; wired-submit re-derives and checks the same steps (_shared/wired-v2.ts).
//
//   POST {bank_version, answers: {scenarios, frequency, tiebreak?}, portrait?: boolean}
//   -> {step: 'tiebreak', question, n, of} | {step: 'portrait', prompt, options} | {step: 'done'}
//
// No child data comes here: prompts carry the literal "{name}" and the page fills in the nickname itself.

import { AnswerError } from '../_shared/wired-engine.ts';
import { cleanAnswers } from '../_shared/wired-submit-core.ts';
import { type Db, loadBank } from '../_shared/wired-submit-flow.ts';
import { nextStep } from '../_shared/wired-v2.ts';
import { wiredJson } from '../_shared/wired-gate.ts';
import { wiredTesterGate } from '../_shared/wired-pilot-pass.ts';

Deno.serve(async (req) => {
  const gate = await wiredTesterGate(req);
  if (gate) return gate;
  if (req.method !== 'POST') return wiredJson(405, { error: 'method_not_allowed' });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return wiredJson(400, { error: 'body must be JSON' });
  }
  const version = typeof body.bank_version === 'string' && /^[a-z0-9]+-v\d+$/.test(body.bank_version) ? body.bank_version : null;
  const answers = cleanAnswers(body.answers);
  if (!version || !answers) return wiredJson(400, { error: 'bank_version and answers are required' });
  const db: Db = { url: Deno.env.get('SUPABASE_URL') ?? '', key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '' };
  try {
    const bank = await loadBank(db, version);
    if (!bank) return wiredJson(400, { error: 'unknown bank_version' });
    return wiredJson(200, nextStep(bank, answers, '{name}', { portrait: body.portrait !== false }));
  } catch (err) {
    if (err instanceof AnswerError) return wiredJson(400, { error: 'invalid', message: err.message });
    console.error('wired-next:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'could_not_continue' });
  }
});
