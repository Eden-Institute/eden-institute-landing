// supabase/functions/notify-founder-digest/zero-alarms.ts
//
// "Should not be zero" alarms for the 8 AM digest (AUDIT CADENCE v2 layer 1, founder tap
// 2026-12-06 "Yes, switch to it").
//
// WHY. The 16-area audit rotation kept reporting "clean" while two real problems sat where
// no check looked: the Online Year got 0 on-site clicks for 8 days after launch, and nothing
// watches a number that should not be zero. Every check in System health asks "did something
// fail?"; none asks "did something that always happens stop happening?". A broken sign-up
// pop-up, a dead buy button or a page nobody can reach fails exactly that second way: no
// error, just silence.
//
// HOW. For each watched number, index.ts reads the newest matching row before today
// (Central time). This file turns that into "quiet for N whole days" and raises an alarm
// when N reaches the watch's threshold. The thresholds come from 90 days of daily counts
// (2026-09-08 to 2026-12-06, non-bot, internal testers left out), set just above the
// longest quiet run each number has had since October, so a normal slow week stays quiet:
//   sign-ups              longest quiet run since 10/1: 2 days  -> alarm at 3
//   free-week emails sent  longest since 10/16: 0 days           -> alarm at 2
//   Online Year visitors   longest since launch 11/28: 2 days    -> alarm at 4
//   Online Year clicks     11/29-12/6 was 8 days of 0 (the miss)  -> alarm at 5
//                          (owner sign-in clicks, oy-signin-*, are not counted)
//   /starter visitors      longest since 10/1: 5 days            -> alarm at 7
//   /books + Back to Eden  longest since 10/1: 1 day             -> alarm at 3
//   Starter + books clicks longest since 10/17: 4 days           -> alarm at 7
//
// Pure: no network, so deno test runs it. A number that could not be read shows as
// "could not be checked", never as a pass.

import type { HealthCheck } from './system-health.ts';

/** How far back index.ts looks for the newest row. Older than this reads as "none". */
export const ZERO_LOOKBACK_DAYS = 60;

export interface ZeroWatch {
  key: string;
  /** Plural noun for the thing counted, as she reads it: "sign-ups". */
  what: string;
  /** Whole quiet days (none at all) that raise the alarm. */
  alarmDays: number;
  /** What a normal week looks like, from the 90-day counts. */
  usual: string;
  /** Where to look first when it goes quiet. */
  lookAt: string;
}

export const ZERO_WATCHES: ZeroWatch[] = [
  { key: 'signups', what: 'new sign-ups', alarmDays: 3, usual: 'usually a few every day', lookAt: 'the sign-up pop-up and the /freebies form, or whether visitors stopped coming' },
  { key: 'free_week_sends', what: 'free-week emails sent', alarmDays: 2, usual: 'usually dozens a day', lookAt: 'the free-week email drain (magnet_email_queue)' },
  { key: 'oy_visits', what: 'visitors on the Online Year pages', alarmDays: 4, usual: 'a few most days since the 11/28 launch', lookAt: 'the Online Year links on the home page, /freebies and the Week 1 pages' },
  { key: 'oy_clicks', what: 'Online Year button clicks', alarmDays: 5, usual: 'after the 11/28 launch it went 8 days with none before anyone noticed', lookAt: 'the Online Year buttons on the site and whether visitors reach the Online Year pages' },
  { key: 'starter_visits', what: 'visitors on the Starter pages', alarmDays: 7, usual: 'one or more most days', lookAt: 'the links to /starter from the free week and the emails' },
  { key: 'books_visits', what: 'visitors on /books and Back to Eden', alarmDays: 3, usual: 'several every day', lookAt: 'the /books and /back-to-eden pages and the links to them' },
  { key: 'shop_clicks', what: 'button clicks on the Starter and book pages', alarmDays: 7, usual: 'a few most weeks', lookAt: 'the buy buttons on /starter, /books and /back-to-eden' },
];

export interface ZeroReading {
  key: string;
  /** Timestamp (ISO) of the newest matching row before today in Central time; null = none in the lookback. */
  lastSeen: string | null;
  /** True when the read itself failed. */
  unread: boolean;
}

/** The digest's own rule for an internal or test address, the same as public.is_internal_person()
 *  (migration 20261130200504): any @edeninstitute.health or @example.com address, or one on the
 *  internal_testers list. A QA or E2E sign-up must not keep the sign-ups alarm quiet. */
export function isInternalEmail(email: string | null | undefined, testers: Set<string>): boolean {
  const e = (email ?? '').trim().toLowerCase();
  if (!e) return false;
  return e.endsWith('@edeninstitute.health') || e.endsWith('@example.com') || testers.has(e);
}

/** The instant Central-time midnight starts `ymd` (-06:00 in winter, -05:00 in summer), as ISO.
 *  The rest of the digest uses a fixed -06:00 window; "before today" here must be the real one,
 *  or a row from 00:00-00:59 CDT today would count as yesterday. */
export function centralMidnightIso(ymd: string): string {
  for (const off of ['-06:00', '-05:00']) {
    const iso = `${ymd}T00:00:00${off}`;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(iso));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    if (`${get('year')}-${get('month')}-${get('day')}` === ymd && get('hour') === '00') return new Date(iso).toISOString();
  }
  return new Date(`${ymd}T00:00:00-06:00`).toISOString();
}

/** Calendar date in Central time for an instant, as YYYY-MM-DD. */
export function centralYmd(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000);
}

/** Whole Central-time days with none, counted back from yesterday. Seen yesterday = 0.
 *  Never seen in the lookback = the lookback itself (at least that many). */
export function quietDays(lastSeen: string | null, todayCt: string): number {
  if (!lastSeen) return ZERO_LOOKBACK_DAYS;
  return Math.max(0, daysBetween(centralYmd(lastSeen), todayCt) - 1);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** One check per watch, in ZERO_WATCHES order. A watch with no reading is "could not be checked". */
export function evaluateZeroAlarms(readings: ZeroReading[], todayCt: string): HealthCheck[] {
  const byKey = new Map(readings.map((r) => [r.key, r]));
  return ZERO_WATCHES.map((w): HealthCheck => {
    const key = `zero_${w.key}`;
    const r = byKey.get(w.key);
    if (!r || r.unread) return { key, ok: null, detail: `${cap(w.what)}: could not be checked.` };
    const q = quietDays(r.lastSeen, todayCt);
    const last = r.lastSeen ? `last one ${shortDate(centralYmd(r.lastSeen))}` : `none in the last ${ZERO_LOOKBACK_DAYS} days`;
    if (q < w.alarmDays) {
      return { key, ok: true, detail: `${cap(w.what)}: ${last}.` };
    }
    const span = r.lastSeen ? `${q} days` : `${ZERO_LOOKBACK_DAYS}+ days`;
    return {
      key,
      ok: false,
      detail: `No ${w.what} for ${span} (${last}; ${w.usual}). Something may be broken: check ${w.lookAt}.`,
    };
  });
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The digest block. All quiet numbers normal: one line. Otherwise each alarm in red. */
export function zeroAlarmsHtml(checks: HealthCheck[]): string {
  if (checks.length === 0) return '';
  const label = `<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:16px 0 8px 0;">Should not be zero</p>`;
  const problems = checks.filter((c) => c.ok !== true);
  if (problems.length === 0) {
    return `${label}
<p style="font-family:Georgia,serif;font-size:13px;color:#1C3A2E;margin:0 0 8px 0;">All ${checks.length} normal: sign-ups, free-week emails, and visits and clicks on the Online Year, Starter and book pages.</p>`;
  }
  const items = problems.map((c) =>
    `<li style="margin:0 0 6px 0;">${c.ok === null ? '<strong>Could not check.</strong> ' : ''}${esc(c.detail)}</li>`
  ).join('');
  return `${label}
<ul style="font-family:Georgia,serif;font-size:13px;color:#8B2E2E;margin:0 0 6px 0;padding-left:18px;">${items}</ul>
<p style="font-family:Georgia,serif;font-size:12px;color:#6B6560;margin:0 0 8px 0;">${checks.length - problems.length} of ${checks.length} normal.</p>`;
}

export function zeroAlarmsTextLines(checks: HealthCheck[]): string[] {
  if (checks.length === 0) return [];
  const problems = checks.filter((c) => c.ok !== true);
  if (problems.length === 0) return [`Should not be zero: all ${checks.length} normal.`];
  return [
    `Should not be zero: ${problems.length} alarm${problems.length === 1 ? '' : 's'} (${checks.length - problems.length} of ${checks.length} normal)`,
    ...problems.map((c) => `  ${c.ok === null ? 'COULD NOT CHECK: ' : 'ALARM: '}${c.detail}`),
  ];
}
