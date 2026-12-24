// supabase/functions/_shared/list-send-plan.ts
//
// Pure rules for list-send, our own sender for list emails (2026-12-23). Kept apart from the
// function so CI's Deno tests cover them. Imported by list-send and notify-founder-digest.

import { utmSlug } from './email-utm.ts';
import { type BroadcastAudience, isBroadcastAudience, RESEND_UNSUBSCRIBE_PLACEHOLDER } from './broadcast-stage-plan.ts';

/** Resend's topic ids (public.email_topic_preferences stores choices by id). A family who unticked one stays out. */
export const TOPIC_IDS = {
  fridays: '87d4ef59-432a-474d-aaf7-666df45ffb73',
  news: 'dad588c3-ed9b-4340-a6b1-cab63133a7a4',
  partners: 'd495f37c-62ab-44a0-9652-3d4344821464',
  // 2026-12-23: the weekly herb activity. Not a Resend topic (it was never offered on Resend's page); the id only
  // fills list_sends.topic_id. Leaving this email is the 'herb_activity' unsubscribe list.
  herb_activity: 'herb_activity',
} as const;
export type ListTopic = keyof typeof TOPIC_IDS;
export const isListTopic = (v: unknown): v is ListTopic => typeof v === 'string' && Object.hasOwn(TOPIC_IDS, v);

const NAME_PLACEHOLDER = /\{\{\{\s*contact\.first_name\s*(?:\|\s*([^{}]*?)\s*)?\}\}\}/g;

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Fill the first-name placeholder the approved emails already use ({{{contact.first_name|there}}}). */
export function fillName(text: string, firstName: string | null, html: boolean): string {
  // Braces come out: a name holding {{ would read as a leftover placeholder and stop the whole email.
  const name = (firstName ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  return text.replace(NAME_PLACEHOLDER, (_m, fallback) => {
    const v = name || String(fallback ?? '');
    return html ? escapeHtml(v) : v;
  });
}

/** Resend's unsubscribe placeholder becomes ours, which applyUnsub() then signs for each person. */
export const useOwnUnsubscribe = (html: string) => html.split(RESEND_UNSUBSCRIBE_PLACEHOLDER).join('{{UNSUB_URL}}');

/** What is wrong with a finished email, or null. Any placeholder left over would reach a family as code. */
export function leftoverProblem(subject: string, html: string): string | null {
  for (const [where, s] of [['subject', subject], ['html', html]] as const) {
    const m = s.match(/\{\{[^}]{0,60}\}?\}?/);
    if (m) return `${where} still holds ${m[0]}`;
  }
  return null;
}

/** The same key for the same batch: Resend then answers a repeat instead of sending it again. It changes only
 *  after Resend certainly refused the batch (refusals), when its people may differ on the next try. */
export const batchKey = (sendId: string, batchNo: number, refusals: number) => `list-send/${sendId}/${batchNo}/${refusals}`;

/** Tags resend-webhook reads into email_events, so opens and clicks count per email. */
export const sendTags = (campaign: string, content: string) => [
  { name: 'campaign', value: utmSlug(campaign).slice(0, 200) || 'list' },
  { name: 'email_key', value: utmSlug(`list ${content}`).slice(0, 200) },
];

export type BatchOutcome = 'sent' | 'refused' | 'retry' | 'hold';

/** What Resend's answer to a batch means. status 0 = no answer (timeout or network). */
export function batchOutcome(status: number, errorName: string): BatchOutcome {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 429) return /quota/.test(errorName) ? 'hold' : 'refused';
  if (status === 0 || status === 408 || status >= 500) return 'retry';
  if (status === 409 && errorName !== 'invalid_idempotent_request') return 'retry';
  return 'hold';
}

/** The weekly herb activity list (2026-12-23, Camila: "Herb activity only"). public.list_send_audience reads it straight
 *  from its own sign-ups; public.broadcast_audience and broadcast-stage never learn the name, so no Friday audience can
 *  hold these families and no Broadcast can be staged for them. */
export const HERB_AUDIENCE = 'herb_activity';

/** The audiences list-send can mail. Advent has its own opt-in and topic, which this sender does not check. */
export const isListAudience = (v: unknown): v is BroadcastAudience | typeof HERB_AUDIENCE =>
  v === HERB_AUDIENCE || (isBroadcastAudience(v) && v !== 'advent_2026');

/** The unsubscribe list an email is signed with: its link and the inbox one-click button leave THIS list only. */
export const listForAudience = (audience: string): 'herb_activity' | 'homeschool' => (audience === HERB_AUDIENCE ? 'herb_activity' : 'homeschool');

/** The herb list and the herb topic only go together: a Friday email can never be signed with the herb list's
 *  unsubscribe, and a herb email can never go to a Friday audience. Returns the problem, or null. */
export function audienceTopicProblem(audience: string, topic: string): string | null {
  if ((audience === HERB_AUDIENCE) === (topic === 'herb_activity')) return null;
  return audience === HERB_AUDIENCE ? 'the herb_activity audience needs topic herb_activity' : 'topic herb_activity is only for the herb_activity audience';
}

/** A Resend Broadcast that could give families this email twice: the same name, or due within a day of it. */
export function broadcastClash(rows: Array<Record<string, unknown>>, name: string, at: number): string | null {
  for (const b of rows) {
    if (!['scheduled', 'queued', 'sending'].includes(String(b.status))) {
      if (b.status === 'sent' && String(b.name ?? '').trim() === name) return `Resend already sent a Broadcast named "${name}"`;
      continue;
    }
    // Resend writes "2027-01-02 01:00:00+00"; one with no readable time counts as a clash.
    const t = Date.parse(String(b.scheduled_at ?? '').trim().replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
    if (String(b.name ?? '').trim() === name || Number.isNaN(t) || Math.abs(t - at) < 86_400_000) {
      return `Resend still has the Broadcast "${b.name}" ${b.status}; cancel it there first`;
    }
  }
  return null;
}

export interface ListSendRow {
  name: string; status: string; scheduled_at: string | null; held_reason: string | null;
  list_send_batches?: Array<{ status: string }> | null;
}
/** The morning digest's line. Every other alert is sent by list-send itself, so this one speaks up when it cannot. */
export function listSendCheck(rows: ListSendRow[] | null, now: number): { key: string; ok: boolean | null; detail: string } {
  const key = 'list_send';
  if (!rows) return { key, ok: null, detail: 'List emails: could not be checked.' };
  const bad: string[] = [];
  for (const r of rows) {
    const late = now - Date.parse(r.scheduled_at ?? '');
    if (r.status === 'held') bad.push(`"${r.name}" is on hold: ${r.held_reason ?? 'no reason saved'}`);
    else if (r.status === 'scheduled' && !(late < 45 * 60_000)) bad.push(`"${r.name}" is past its time and has not started`);
    else if (r.status === 'sending' && !(late < 2 * 3_600_000)) bad.push(`"${r.name}" is still going out hours later`);
    const lost = (r.list_send_batches ?? []).filter((b) => b.status === 'unknown').length;
    if (lost) bad.push(`"${r.name}": ${lost} group(s) of up to 100 may not have gotten it`);
  }
  return bad.length ? { key, ok: false, detail: `List emails: ${bad.join('; ')}.` } : { key, ok: true, detail: 'List emails: on time.' };
}

/** A schedule time leaves 15 minutes to cancel and is no more than 60 days off. */
export function checkSendAt(v: unknown, now: number): { iso: string } | { error: string } {
  // A time with no zone would be read as UTC and go out hours early, so the zone is required.
  if (typeof v !== 'string' || !/T.*(Z|[+-]\d{2}:?\d{2})$/.test(v.trim())) return { error: 'scheduled_at must be ISO 8601 with a time zone' };
  const t = Date.parse(v.trim());
  if (Number.isNaN(t)) return { error: 'scheduled_at must be ISO 8601 with a time zone' };
  if (t < now + 15 * 60_000) return { error: 'scheduled_at must be at least 15 minutes from now' };
  if (t > now + 60 * 86_400_000) return { error: 'scheduled_at must be within 60 days' };
  return { iso: new Date(t).toISOString() };
}
