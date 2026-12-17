// supabase/functions/_shared/wired-link-email.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole"): when a quiz for a child already done this school year is
// sent WITHOUT her own private link, the screen no longer opens the results. It says "We just emailed your private link
// to [email]", and this email carries the family link to that address, so only whoever reads that inbox gets in.
//
// Words APPROVED word for word 2026-12-15 ~14:09 CT (Camila typed "All 3 OK" in the NP chat; plan 1.4b step 1b). Change them only with her OK.
// The screen lines that promise this email are in web/lib/wiredCopy.ts (LINK_SCOPE).
//
// Sent straight to Resend (like wired-delete's confirm email), never through the queue: at most ONE per address per
// 24 hours, counted from a durable row in public.email_oneoff_log (campaign 'wired_results_link'; that table exists for
// send idempotency, service role only), so typing her address again and again cannot flood her inbox. The
// Idempotency-Key is stable for that claim, and Resend's 409 counts as sent. A hard bounce or spam complaint still blocks it
// (email_send_blocked, the transactional list, like the drain's must-send emails).

import { BRAND, emailShell } from './nurture-email-templates.ts';
import { tagEmailHtml } from './email-utm.ts';
import { footer, SITE } from './wired-email-tx.ts';
import { type Db, pg } from './wired-submit-flow.ts';
import { signWiredToken } from './wired-token.ts';

/** APPROVED word for word 2026-12-15 ~14:09 CT (Camila typed "All 3 OK" in the NP chat; plan 1.4b step 1b). [Nickname] = the child the quiz was for. */
export const LINK_EMAIL = {
  subject: "Your private link to [Nickname]'s results",
  preview: 'Your Wired quiz results, all in one place.',
  greeting: 'Hi,',
  lines: [
    "Someone just took the Wired quiz for [Nickname] again with this email address. You already have [Nickname]'s results, so here is your private link to them.",
    '[button]',
    "It opens the results for every child you've taken the quiz for. Keep this email, and please don't share the link.",
    "Didn't take the quiz just now? Nothing has changed, and your children's results stay private. Just ignore this email.",
  ],
  button: 'See my results',
  footer: '[business name and mailing address]',
} as const;

const UTM = 'utm_source=email&utm_medium=email&utm_campaign=learner_quiz&utm_content=results_link';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildLinkEmail(o: { nickname: string; resultsToken: string }): { subject: string; html: string; text: string; buttonUrl: string } {
  const fill = (s: string) => s.replace(/\[Nickname\]/g, o.nickname);
  const buttonUrl = `${SITE}/wired/results?t=${encodeURIComponent(o.resultsToken)}&${UTM}`;
  const p = (s: string) => `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};">${esc(s)}</p>`;
  const button = `<p style="margin:8px 0 24px 0;text-align:center;"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#2C3E2D;color:#FFFFFF;font-family:Georgia,serif;font-size:15px;font-weight:bold;text-decoration:none;padding:12px 26px;border-radius:4px;">${esc(LINK_EMAIL.button)}</a></p>`;
  const foot = footer(LINK_EMAIL.footer);
  const preview = fill(LINK_EMAIL.preview);
  const html = emailShell(
    `<span style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</span>` + p(LINK_EMAIL.greeting) +
      LINK_EMAIL.lines.map((s) => (s === '[button]' ? button : p(fill(s)))).join('') +
      `<p style="margin:24px 0 0 0;font-family:Georgia,serif;font-size:16px;font-weight:bold;">Camila</p>` +
      `<p style="margin:4px 0 0 0;font-family:Georgia,serif;font-size:14px;">The Eden Institute</p>`,
    foot.html,
    { shopCard: false },
  );
  const text = [
    LINK_EMAIL.greeting,
    ...LINK_EMAIL.lines.map((s) => (s === '[button]' ? `${LINK_EMAIL.button}: ${buttonUrl}` : fill(s))),
    'Camila', 'The Eden Institute', '', foot.text,
  ].join('\n\n');
  return { subject: fill(LINK_EMAIL.subject), html: tagEmailHtml(html, { medium: 'nurture', campaign: 'learner_quiz', content: 'results_link' }), text, buttonUrl };
}

const FROM = 'Camila at The Eden Institute <hello@edeninstitute.health>';
const REPLY_TO = 'hello@edeninstitute.health';
/** Its row in public.email_oneoff_log (one row per address: campaign + email is the key). */
export const LINK_EMAIL_CAMPAIGN = 'wired_results_link';
export const LINK_EMAIL_WINDOW_MS = 24 * 3600 * 1000;

/**
 * Claim this address's one results-link email for the next 24 hours, durably and atomically, in email_oneoff_log
 * (service role; its purpose is send idempotency). A row older than 24 hours is taken over by a conditional update; no
 * row yet is inserted (ignore-duplicates). Two requests at the same moment: only one gets a row back. Returns the
 * claim's time (it names the Resend Idempotency-Key), or null when an email already went out within 24 hours.
 */
export async function claimLinkEmail(db: Db, email: string, now: Date): Promise<string | null> {
  const at = now.toISOString();
  const since = new Date(now.getTime() - LINK_EMAIL_WINDOW_MS).toISOString();
  const key = `campaign=eq.${LINK_EMAIL_CAMPAIGN}&email=eq.${encodeURIComponent(email)}`;
  const taken = await pg<unknown[]>(db, `email_oneoff_log?${key}&sent_at=lt.${encodeURIComponent(since)}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ sent_at: at, status: 'claimed', error: null }),
  });
  if (taken?.length) return at;
  const added = await pg<unknown[]>(db, 'email_oneoff_log?on_conflict=campaign,email', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ campaign: LINK_EMAIL_CAMPAIGN, email, sent_at: at, status: 'claimed' }),
  });
  return added?.length ? at : null;
}

/**
 * Email the family's private results link to the family's own address (never to anything typed on the page), at most
 * ONCE per address per 24 hours (claimLinkEmail). Returns 'sent', 'already_sent' (one went out within 24 hours, or
 * Resend already has this claim's send), 'blocked' (bounce / complaint) or 'no_family' (no such family or child).
 * Throws on a Resend or database failure (the caller logs it); a failed send gives its claim back.
 */
export async function sendResultsLinkEmail(
  db: Db, familyId: string, childId: string, opts: { resendKey: string; now?: Date },
): Promise<'sent' | 'already_sent' | 'blocked' | 'no_family'> {
  const fam = (await pg<{ email: string }[]>(db, `wired_families?id=eq.${familyId}&select=email&limit=1`))?.[0];
  // The child's name as stored (never as typed on the page), read for this family only.
  const kid = (await pg<{ nickname: string }[]>(db, `wired_children?id=eq.${childId}&family_id=eq.${familyId}&select=nickname&limit=1`))?.[0];
  if (!fam?.email || !kid?.nickname) return 'no_family';
  const email = fam.email.trim().toLowerCase();
  const now = opts.now ?? new Date();
  const blocked = await pg<boolean>(db, 'rpc/email_send_blocked', {
    method: 'POST', body: JSON.stringify({ p_email: email, p_list: 'transactional', p_queued_at: now.toISOString() }),
  });
  if (blocked === true) return 'blocked';
  if (!opts.resendKey) throw new Error('RESEND_API_KEY is not set');
  const claim = await claimLinkEmail(db, email, now);
  if (!claim) return 'already_sent';
  const row = `email_oneoff_log?campaign=eq.${LINK_EMAIL_CAMPAIGN}&email=eq.${encodeURIComponent(email)}&sent_at=eq.${encodeURIComponent(claim)}`;
  try {
    const mail = buildLinkEmail({ nickname: kid.nickname, resultsToken: await signWiredToken({ familyId, purpose: 'results' }) });
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.resendKey}`, 'Content-Type': 'application/json',
        // One key per claim (= per 24-hour window); the token is signed once per claim, so a retry sends the same body.
        'Idempotency-Key': `wired-results-link-${familyId}-${claim}`,
      },
      body: JSON.stringify({
        from: FROM, reply_to: REPLY_TO, to: [email], subject: mail.subject, html: mail.html, text: mail.text,
        tags: [{ name: 'category', value: 'wired_results_link' }],
      }),
    });
    const text = await res.text().catch(() => '');
    // 409: Resend already took this key (a send for this very claim): it is sent, not an error.
    if (!res.ok && res.status !== 409) throw new Error(`Resend ${res.status}: ${text.slice(0, 200)}`);
    await pg(db, row, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'sent' }) });
    return res.status === 409 ? 'already_sent' : 'sent';
  } catch (err) {
    // Give the claim back, so the next quiz can email her (the row's time goes back to the start of time).
    await pg(db, row, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ sent_at: new Date(0).toISOString(), status: 'failed', error: (err instanceof Error ? err.message : String(err)).slice(0, 300) }),
    }).catch(() => {});
    throw err;
  }
}
