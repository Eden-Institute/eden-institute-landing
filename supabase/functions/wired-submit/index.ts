// wired-submit: score and store one completed quiz (Fearfully & Wonderfully Wired, W3;
// spec sections 7.1, 7.2, 8 + section 18 answers 9 and 14). Public POST, DARK until
// WIRED_ENABLED. verify_jwt = false (config.toml).
//
// Flow: dark gate -> rate limits (60 per IP per hour, 10 per email per hour; fail open)
// -> parse + validate -> processSubmission (_shared/wired-submit-flow.ts: score, blend,
// match, ONE RPC write) -> a signed results token.
// If the database cannot be reached (5xx or network, after the RPC call itself): the full
// payload goes to wired_failures and the caller gets 502 {saved: true}; the replay cron
// (wired-replay-failures, every 30 min) finishes it. Email 1 + the free PDF land in W7/W8.
// 2026-11-21: her own questions (adult-v1) may come from her private results page as {set: 'adult', token}; the
// family's email is read from the token, and her first answers queue the complete Family Map once (when she has one).
// 2026-12-15 privacy fix (ticket "Wired results link hole", _shared/wired-link-scope.ts): the link this function hands
// the screen opens only the child just finished, unless she came in through her OWN private link (a family-wide
// results link saved on her device, sent as x-wired-pass) or her tester pass. Then, and only then, the family link.
//   - a repeat quiz for a child already done, sent without her own link: no link at all (409 {emailed: true}); the
//     family link is emailed to the family's own address (_shared/wired-link-email.ts, at most once an hour);
//   - a quiz for a new child under a known address: a one-child link, never the family's;
//   - her own questions (adult set): only with her own family link (body token) or her tester pass, else 401;
//   - a first name typed with somebody else's address never overwrites the name our emails greet her with.
// Round 2 (2026-12-15, independent review): a quiz for an EXISTING child of the address (her nickname, any year, or a
// child_id) that does not prove the family (her family link, her tester pass, or that child's yearly-retake link)
// writes NOTHING: no grade, no results, no session. It is answered like a repeat (409, the link by email); `this_year`
// picks the screen line (false = a child from an earlier school year).

import { bumpRateBucket, clientIp } from '../_shared/rate-bucket.ts';
import { parseSubmission } from '../_shared/wired-submit-core.ts';
import { adultBodyFromToken, type Db, processSubmission, WiredBadRequest, WiredUnavailable } from '../_shared/wired-submit-flow.ts';
import { wiredJson } from '../_shared/wired-gate.ts';
import { wiredAccess } from '../_shared/wired-pilot-pass.ts';
import { addressFamily, existingChild, type LinkProof, linkProof, provesChild, provesFamily, screenToken } from '../_shared/wired-link-scope.ts';
import { sendResultsLinkEmail } from '../_shared/wired-link-email.ts';

const IP_PER_HOUR = 60;
const EMAIL_PER_HOUR = 10;

async function deadLetter(db: Db, body: unknown, email: string | null, status: number | null, message: string): Promise<boolean> {
  try {
    const res = await fetch(`${db.url}/rest/v1/wired_failures`, {
      method: 'POST',
      headers: { apikey: db.key, Authorization: `Bearer ${db.key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ email_lower: email, raw_payload: body ?? {}, postgrest_status: status, ef_error_message: message.slice(0, 500) }),
      signal: AbortSignal.timeout(15_000),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const access = await wiredAccess(req);
  if (!access.ok) return access.response;
  if (req.method !== 'POST') return wiredJson(405, { error: 'method_not_allowed' });

  const db: Db = { url: Deno.env.get('SUPABASE_URL') ?? '', key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '' };
  const pepper = Deno.env.get('WIRED_EMAIL_PEPPER') ?? '';

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return wiredJson(400, { error: 'body must be JSON' });
  }
  // 2026-12-15: what the request proves (her own family link on this device, or her tester pass).
  let proof: LinkProof;
  try {
    proof = await linkProof(req, access);
  } catch (err) {
    console.error('wired-submit: cannot read the results token:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'server_misconfigured' });
  }
  // 2026-11-21: her own questions from her private results page ({set: 'adult', token}): the family's email comes
  // from the token's family, never from the page.
  let fromToken = false;
  try {
    const resolved = await adultBodyFromToken(db, body);
    if (resolved === null) return wiredJson(401, { error: 'invalid_or_expired_link' });
    fromToken = resolved !== body;
    body = resolved;
    // 2026-11-22 testers-only pilot: in through the pilot pass (quiz still dark), the quiz is saved under the email she
    // APPLIED with (the address her "You're in" went to), whatever was typed in the email box, so the pilot ladder
    // (selectedPilot by the family's email) always finds her. Her own-questions path already uses the token's family.
    if (!fromToken && access.via === 'tester' && body && typeof body === 'object') {
      body = { ...(body as Record<string, unknown>), email: access.tester.email };
    }
  } catch (err) {
    if (err instanceof WiredUnavailable) return wiredJson(502, { error: 'try_again' });
    console.error('wired-submit: cannot read the results token:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'server_misconfigured' });
  }
  const parsed = parseSubmission(body);
  if (!parsed.ok) return wiredJson(400, { error: 'invalid', details: parsed.errors });
  const sub = parsed.value;
  // 2026-12-15: her own questions only with her own link (the results page sends it) or her tester pass. A typed
  // address alone never writes them, and never gets a link back.
  if (!sub.child && !fromToken && !proof.testerPass) return wiredJson(401, { error: 'own_link_required' });

  const ip = clientIp(req);
  const [ipCount, emailCount] = await Promise.all([
    ip ? bumpRateBucket({ supabaseUrl: db.url, serviceKey: db.key, key: `wired_submit:ip:${ip}`, windowSeconds: 3600 }) : Promise.resolve(null),
    bumpRateBucket({ supabaseUrl: db.url, serviceKey: db.key, key: `wired_submit:email:${sub.email}`, windowSeconds: 3600 }),
  ]);
  if ((ipCount ?? 0) > IP_PER_HOUR || (emailCount ?? 0) > EMAIL_PER_HOUR) {
    return wiredJson(429, { error: 'too_many', message: 'Too many quizzes from here in the last hour. Please try again a little later.' });
  }

  // 2026-12-15: a first name typed with an address that already has a family, by someone without that family's own
  // link, is dropped (wired_submit keeps the stored name when none is sent). A new family keeps the typed name.
  // Round 2: an existing child of that address is written only when the request proves it (provesChild).
  if (!fromToken && !proof.testerPass) {
    let famId: string | null;
    let hit: { childId: string; thisYear: boolean } | null = null;
    try {
      famId = await addressFamily(db, sub.email);
      if (famId && famId !== proof.familyId) hit = await existingChild(db, famId, sub);
    } catch (err) {
      // Cannot tell whose address or child it is: write nothing, never risk it.
      console.error('wired-submit: cannot read the address family:', err instanceof Error ? err.message : String(err));
      return wiredJson(503, { error: 'try_again' });
    }
    if (famId && famId !== proof.familyId) sub.first_name = null;
    if (famId && hit && !provesChild(proof, famId, hit.childId)) {
      emailLinkInBackground(db, famId, hit.childId);
      return wiredJson(409, { status: 'already_completed', emailed: true, this_year: hit.thisYear });
    }
  }

  let outcome;
  try {
    try {
      outcome = await processSubmission(db, sub, { pepper });
    } catch (err) {
      if (!(err instanceof WiredUnavailable)) throw err;
      outcome = await processSubmission(db, sub, { pepper }); // retry once, like record-quiz-completion
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof WiredBadRequest) return wiredJson(400, { error: 'invalid', details: [message] });
    if (err instanceof WiredUnavailable) {
      // A dropped first name stays dropped when the replay cron finishes it.
      const kept = sub.first_name === null && body && typeof body === 'object' ? { ...(body as Record<string, unknown>), first_name: null } : body;
      const saved = await deadLetter(db, kept, sub.email, null, message);
      console.error(`wired-submit: database unavailable, dead-lettered=${saved}: ${message}`);
      return wiredJson(502, { error: 'saved_for_later', saved, message: 'We saved your answers. Your results are on their way by email.' });
    }
    console.error('wired-submit: failed:', message);
    return wiredJson(500, { error: 'could_not_save' });
  }

  if (outcome.status === 'unknown_child') return wiredJson(404, { error: 'unknown_child' });
  // 2026-12-15: the family link only for her own family, proven; otherwise the screen gets this one child at most.
  const proven = fromToken || provesFamily(proof, outcome.family_id);
  if (outcome.status === 'already_completed' && !proven) {
    // No link on screen at all: the private link goes to the family's own inbox (at most once a day).
    if (outcome.child_id) emailLinkInBackground(db, outcome.family_id, outcome.child_id);
    return wiredJson(409, { status: 'already_completed', emailed: true, this_year: true });
  }
  let token: string;
  try {
    token = await screenToken(outcome.family_id, outcome.child_id, proven);
  } catch (err) {
    console.error('wired-submit: cannot sign the results token:', err instanceof Error ? err.message : String(err));
    return wiredJson(500, { error: 'could_not_sign' });
  }
  if (outcome.status === 'already_completed') {
    return wiredJson(409, { status: 'already_completed', child_id: outcome.child_id ?? null, token });
  }
  // W8a: email 1 was queued (or, 2026-11-21, the complete Family Map after her own questions); nudge wired-pdf so it
  // goes out in seconds (the 5-minute cron is the backstop).
  if (outcome.unlocked || outcome.family_map_update) runInBackground(kickWiredPdf(db));
  return wiredJson(200, { status: 'ok', child_id: outcome.child_id ?? null, token, results: outcome.results ?? null });
});

/** The family's private link, emailed to the family's own address (at most once a day, _shared/wired-link-email.ts). */
function emailLinkInBackground(db: Db, familyId: string, childId: string): void {
  runInBackground(sendResultsLinkEmail(db, familyId, childId, { resendKey: Deno.env.get('RESEND_API_KEY') ?? '' })
    .then((r) => { if (r !== 'sent') console.log(`wired-submit: results-link email not sent (${r})`); })
    .catch((err) => console.error('wired-submit: results-link email failed:', err instanceof Error ? err.message : String(err))));
}

function runInBackground(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(p);
  else void p;
}

/** Fire-and-forget nudge to wired-pdf (service role). Never throws. */
async function kickWiredPdf(db: Db): Promise<void> {
  try {
    const res = await fetch(`${db.url}/functions/v1/wired-pdf`, {
      method: 'POST', headers: { Authorization: `Bearer ${db.key}`, 'Content-Type': 'application/json' }, body: '{}',
    });
    if (!res.ok) console.warn(`wired-submit: wired-pdf kick returned ${res.status}; cron will pick it up`);
  } catch (err) {
    console.warn('wired-submit: wired-pdf kick failed; cron will pick it up:', err instanceof Error ? err.message : String(err));
  }
}
