// Emails for the Tales & Table Talk podcast list (entry_funnel 'podcast', signups
// from edeninstitute.health/tales-and-table-talk, and from talesandtabletalk.com until
// that domain is pointed at the network show page, founder decision 2026-09-18). The
// footer names the list, not a site, so it stays true wherever the signup came from.
//
// Deliberately NOT built on nurture-email-templates' emailShell: that shell carries
// the Eden Institute header and shop card, and the podcast is its own brand. Colours
// follow TTT_Brand_Guide_v1_2026-09-13 (Espresso #2A231E, Linen #F5EDD6, Soft Gold
// #E8D5A3, Parchment #FAF6EE). Special Elite cannot be relied on in mail clients, so
// the body is set in Georgia, the same fallback the Eden emails use.
//
// The postal line comes from receipt.ts's SELLER_ADDRESS so it can never drift from
// the address on every other email (the 2026-07-20 wrong-address incident).
//
// Copy approved by Camila 2026-09-17, verbatim. Voice rule: no em dashes.
// podcast-email-templates.test.ts pins the wording and the legal footer.

import { SELLER_ADDRESS } from './receipt.ts';
import { escapeHtml } from './html-escape.ts';

const ESPRESSO = '#2A231E';
const LINEN = '#F5EDD6';
const SOFT_GOLD = '#E8D5A3';
const PARCHMENT = '#FAF6EE';

function para(text: string): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.65;color:${ESPRESSO};margin:0 0 18px 0;">${text}</p>`;
}

/** The masthead and list line per show. Tales & Table Talk is the original; the CCP one is a DRAFT (2026-12-10). */
export const PODCAST_SHELLS = {
  ttt: { title: 'Tales &amp; Table Talk', tagline: 'Read-alouds for moms and their littles', list: 'the Tales &amp; Table Talk list' },
  ccp: { title: 'Crunchy Christian Podcast', tagline: 'Back to Eden. Back to Truth.', list: 'the Crunchy Christian Podcast list' },
} as const;
export type PodcastShellKey = keyof typeof PODCAST_SHELLS;

export function podcastShell(body: string, preheaderText = '', show: PodcastShellKey = 'ttt'): string {
  const head = PODCAST_SHELLS[show];
  const pre = preheaderText
    ? `<div style="display:none;font-size:1px;color:${LINEN};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheaderText)}</div>`
    : '';
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:${LINEN};">
${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${LINEN};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="background:${ESPRESSO};padding:28px 24px;text-align:center;">
<p style="font-family:Georgia,serif;font-size:24px;color:${LINEN};margin:0;">${head.title}</p>
<p style="font-family:Georgia,serif;font-size:15px;color:${SOFT_GOLD};margin:8px 0 0 0;">${head.tagline}</p>
</td></tr>
<tr><td style="background:${PARCHMENT};padding:32px 28px 16px 28px;">
${body}
</td></tr>
<tr><td style="background:${ESPRESSO};padding:20px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="text-align:center;padding-bottom:10px;"><a href="https://www.youtube.com/@TheCrunchyTable" style="font-family:Georgia,serif;font-size:12px;color:${LINEN};text-decoration:underline;">Watch on YouTube</a></td></tr>
<tr><td style="font-family:Georgia,serif;font-size:11px;color:${LINEN};text-align:center;">You're receiving this because you joined ${head.list}.</td></tr>
<tr><td style="font-family:Georgia,serif;font-size:11px;color:${LINEN};text-align:center;padding-top:6px;">Rooted in Faith Ventures LLC &middot; ${SELLER_ADDRESS}</td></tr>
<tr><td style="text-align:center;padding-top:8px;"><a href="{{UNSUB_URL}}" style="font-family:Georgia,serif;font-size:11px;color:${LINEN};text-decoration:underline;">Unsubscribe</a></td></tr>
</table>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** firstName must already be HTML-escaped by the caller (resend-waitlist does this). */
export function buildPodcastWelcomeEmail(firstName: string): { subject: string; html: string } {
  const body = [
    para(`Hi ${firstName},`),
    para("Thank you for joining the Tales and Table Talk list. I'm so glad you're here."),
    para('Tales and Table Talk is a read-aloud podcast for moms and their littles, with a new episode every other week. Every episode is a story, and every episode ends at the table, with my girls and me talking about what we just heard.'),
    para("We launch in January on the Ultimate Homeschool Podcast Network. You'll be the first to hear when the first episode goes live, along with the printable questions that go with it."),
    para('Until then, go read them something, and then talk about it.'),
    `<p style="font-family:Georgia,serif;font-size:16px;color:${ESPRESSO};margin:8px 0 16px 0;">Camila</p>`,
  ].join('\n');
  return {
    subject: "You're on the list for Tales & Table Talk",
    html: podcastShell(body),
  };
}

/**
 * APPROVED 2026-12-10 (Camila, from the inbox proof: "Approve, switch it on"): the Crunchy Christian Podcast welcome,
 * sent by resend-waitlist to sign-ups that ask for CCP only (sender 'Crunchy Christian Podcast'). Facts: every Monday from January 4 on the Ultimate Homeschool Podcast Network
 * (the network's CCP page); the trailer is on YouTube (youtu.be/EGCYEFuqzbk, L6 12/9). Voice rule: no em dashes.
 * firstName must already be HTML-escaped by the caller.
 */
export const CCP_TRAILER_URL = 'https://youtu.be/EGCYEFuqzbk';
export function buildCcpWelcomeEmail(firstName: string): { subject: string; html: string } {
  const body = [
    para(`Hi ${firstName},`),
    para("Thank you for joining the Crunchy Christian Podcast list. I'm so glad you're here."),
    para('The Crunchy Christian Podcast is for Christian moms. Each week I share one clear idea about the body God made, the plants He gave, and what Scripture says, so you can care for your family with confidence.'),
    para("New episodes start Monday, January 4, on the Ultimate Homeschool Podcast Network, with a new one every Monday after that. You'll hear from me the day the first episode goes live."),
    para(`Until then, you can watch the trailer on YouTube: <a href="${CCP_TRAILER_URL}" style="color:${ESPRESSO};text-decoration:underline;">watch the trailer</a>.`),
    `<p style="font-family:Georgia,serif;font-size:16px;color:${ESPRESSO};margin:8px 0 16px 0;">Camila</p>`,
  ].join(String.fromCharCode(10));
  return {
    subject: "You're on the list for the Crunchy Christian Podcast",
    html: podcastShell(body, '', 'ccp'),
  };
}

// ── Broadcasts to the podcast list (sent by the podcast-announce function) ──
//
// A campaign is plain text, not HTML: every paragraph is escaped at render, so copy
// pasted from a doc cannot inject markup. The greeting ("Hi {name},") and the sign-off
// are added here, so the campaign holds only the body. validatePodcastCampaign runs
// before anything renders or sends; podcast-announce refuses a campaign that fails it.

export interface PodcastCampaign {
  /** Idempotency key: every address is claimed once per key in founders_send_log. */
  key: string;
  subject: string;
  /** Inbox preview line shown after the subject. */
  preheader: string;
  /** Body paragraphs, plain text, in order. No greeting, no sign-off. */
  paragraphs: string[];
  button?: { label: string; url: string };
  /** Who approved this exact copy and when, e.g. "Camila 2027-01-05". Required. */
  approvedBy: string;
  /** Which show's masthead and list line it wears, and (in podcast-announce) whose list gets it. Default 'ttt'. */
  show?: PodcastShellKey;
}

const EM_DASH = '\u2014';

export function validatePodcastCampaign(c: PodcastCampaign): string[] {
  const errors: string[] = [];
  if (!/^podcast_[a-z0-9_]{3,80}$/.test(c.key)) {
    errors.push('key must look like podcast_<lowercase_words>, e.g. podcast_episode1_launch_2027_01');
  }
  if (!c.subject.trim()) errors.push('subject is empty');
  if (!c.preheader.trim()) errors.push('preheader is empty');
  if (c.paragraphs.length === 0 || c.paragraphs.some((x) => !x.trim())) {
    errors.push('paragraphs must be non-empty');
  }
  if (!c.approvedBy.trim()) errors.push('approvedBy is empty: no send without a named approval');
  const allText = [c.subject, c.preheader, ...c.paragraphs, c.button?.label ?? ''].join(' ');
  if (allText.includes(EM_DASH)) errors.push('copy contains an em dash (voice rule)');
  if (c.show !== undefined && !(c.show in PODCAST_SHELLS)) errors.push('show must be ttt or ccp');
  if (c.button) {
    if (!c.button.label.trim()) errors.push('button label is empty');
    let ok = false;
    try {
      ok = new URL(c.button.url).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) errors.push('button url must be an absolute https URL');
  }
  return errors;
}

function broadcastButton(label: string, url: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px 0;">
<tr><td align="center">
<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;background:${ESPRESSO};color:${SOFT_GOLD};font-family:Georgia,serif;font-size:16px;text-decoration:none;padding:14px 36px;border-radius:2px;">${escapeHtml(label)}</a>
</td></tr>
</table>`;
}

/**
 * Render one broadcast for one recipient. firstName is RAW text here (it is escaped
 * below), unlike buildPodcastWelcomeEmail, whose caller passes pre-escaped HTML.
 * Throws if the campaign fails validation, so an invalid campaign cannot render.
 */
export function buildPodcastBroadcastEmail(
  firstName: string,
  c: PodcastCampaign,
): { subject: string; html: string } {
  const errors = validatePodcastCampaign(c);
  if (errors.length) throw new Error(`invalid podcast campaign: ${errors.join('; ')}`);
  const name = firstName.trim() || 'there';
  const body = [
    para(`Hi ${escapeHtml(name)},`),
    ...c.paragraphs.map((x) => para(escapeHtml(x))),
    c.button ? broadcastButton(c.button.label, c.button.url) : '',
    `<p style="font-family:Georgia,serif;font-size:16px;color:${ESPRESSO};margin:8px 0 16px 0;">Camila</p>`,
  ].filter(Boolean).join('\n');
  return { subject: c.subject, html: podcastShell(body, c.preheader, c.show ?? 'ttt') };
}

