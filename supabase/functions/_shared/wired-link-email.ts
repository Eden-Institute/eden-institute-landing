// supabase/functions/_shared/wired-link-email.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole"): when a quiz for a child already done this school year is
// sent WITHOUT her own private link, the screen no longer opens the results. It says "We just emailed your private link
// to [email]", and this email carries the family link to that address, so only whoever reads that inbox gets in.
//
// 🛑 DRAFT WORDS, NOT YET APPROVED BY CAMILA. Everything in LINK_EMAIL_DRAFT needs her OK before this ships; the screen
// lines that promise this email are in web/lib/wiredCopy.ts (LINK_SCOPE_DRAFT).
//
// Sent straight to Resend (like wired-delete's confirm email), never through the queue: at most ONE per family per
// hour (the Idempotency-Key carries the hour), on top of wired-submit's 10-per-email-per-hour limit, so typing her
// address again and again cannot flood her inbox. A hard bounce or spam complaint still blocks it
// (email_send_blocked, the transactional list, like the drain's must-send emails).

import { BRAND, emailShell } from './nurture-email-templates.ts';
import { tagEmailHtml } from './email-utm.ts';
import { footer, SITE } from './wired-email-tx.ts';
import { type Db, pg } from './wired-submit-flow.ts';
import { signWiredToken } from './wired-token.ts';

/** 🛑 DRAFT (2026-12-15): needs Camila's OK. [Nickname] = the child the quiz was for. */
export const LINK_EMAIL_DRAFT = {
  subject: "Your private link to [Nickname]'s results",
  preview: 'Your Wired quiz results, all in one place.',
  greeting: 'Hi,',
  lines: [
    "Someone just took the Wired quiz for [Nickname] again with this email address. You already have [Nickname]'s results for this school year, so here is your private link to them.",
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
  const button = `<p style="margin:8px 0 24px 0;text-align:center;"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#2C3E2D;color:#FFFFFF;font-family:Georgia,serif;font-size:15px;font-weight:bold;text-decoration:none;padding:12px 26px;border-radius:4px;">${esc(LINK_EMAIL_DRAFT.button)}</a></p>`;
  const foot = footer(LINK_EMAIL_DRAFT.footer);
  const preview = fill(LINK_EMAIL_DRAFT.preview);
  const html = emailShell(
    `<span style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</span>` + p(LINK_EMAIL_DRAFT.greeting) +
      LINK_EMAIL_DRAFT.lines.map((s) => (s === '[button]' ? button : p(fill(s)))).join('') +
      `<p style="margin:24px 0 0 0;font-family:Georgia,serif;font-size:16px;font-weight:bold;">Camila</p>` +
      `<p style="margin:4px 0 0 0;font-family:Georgia,serif;font-size:14px;">The Eden Institute</p>`,
    foot.html,
    { shopCard: false },
  );
  const text = [
    LINK_EMAIL_DRAFT.greeting,
    ...LINK_EMAIL_DRAFT.lines.map((s) => (s === '[button]' ? `${LINK_EMAIL_DRAFT.button}: ${buttonUrl}` : fill(s))),
    'Camila', 'The Eden Institute', '', foot.text,
  ].join('\n\n');
  return { subject: fill(LINK_EMAIL_DRAFT.subject), html: tagEmailHtml(html, { medium: 'nurture', campaign: 'learner_quiz', content: 'results_link' }), text, buttonUrl };
}

const FROM = 'Camila at The Eden Institute <hello@edeninstitute.health>';
const REPLY_TO = 'hello@edeninstitute.health';

/**
 * Email the family's private results link to the family's own address (never to anything typed on the page). Returns
 * 'sent', 'blocked' (bounce / complaint) or 'no_family' (no such family or child). Throws on a Resend or database
 * failure (the caller logs it).
 */
export async function sendResultsLinkEmail(
  db: Db, familyId: string, childId: string, opts: { resendKey: string; now?: Date },
): Promise<'sent' | 'blocked' | 'no_family'> {
  const fam = (await pg<{ email: string }[]>(db, `wired_families?id=eq.${familyId}&select=email&limit=1`))?.[0];
  // The child's name as stored (never as typed on the page), read for this family only.
  const kid = (await pg<{ nickname: string }[]>(db, `wired_children?id=eq.${childId}&family_id=eq.${familyId}&select=nickname&limit=1`))?.[0];
  if (!fam?.email || !kid?.nickname) return 'no_family';
  const nickname = kid.nickname;
  const now = opts.now ?? new Date();
  const blocked = await pg<boolean>(db, 'rpc/email_send_blocked', {
    method: 'POST', body: JSON.stringify({ p_email: fam.email, p_list: 'transactional', p_queued_at: now.toISOString() }),
  });
  if (blocked === true) return 'blocked';
  if (!opts.resendKey) throw new Error('RESEND_API_KEY is not set');
  const mail = buildLinkEmail({ nickname, resultsToken: await signWiredToken({ familyId, purpose: 'results' }) });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.resendKey}`, 'Content-Type': 'application/json',
      'Idempotency-Key': `wired-results-link-${familyId}-${Math.floor(now.getTime() / 3_600_000)}`,
    },
    body: JSON.stringify({
      from: FROM, reply_to: REPLY_TO, to: [fam.email], subject: mail.subject, html: mail.html, text: mail.text,
      tags: [{ name: 'category', value: 'wired_results_link' }],
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  await res.body?.cancel().catch(() => {});
  return 'sent';
}
