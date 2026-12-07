// deno test --no-lock -A supabase/functions/notify-founder-digest/zero-alarms.test.ts
//
// "Should not be zero" alarms (AUDIT CADENCE v2 layer 1) and the nightly live-data test line.
// The first test replays the real miss these were built for: the Online Year got no on-site
// clicks from 12/1 to 12/6 and nothing in the digest said so.

import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  centralMidnightIso,
  centralYmd,
  evaluateZeroAlarms,
  isInternalEmail,
  quietDays,
  ZERO_LOOKBACK_DAYS,
  ZERO_WATCHES,
  zeroAlarmsHtml,
  zeroAlarmsTextLines,
  type ZeroReading,
} from './zero-alarms.ts';
import {
  evaluateSystemHealth,
  hasHealthProblem,
  LIVE_TESTS_MAX_AGE_HOURS,
  pickLiveTestRun,
  type SystemHealthInput,
} from './system-health.ts';

/** Every watch seen yesterday (Central). */
const allYesterday = (todayCt: string): ZeroReading[] =>
  ZERO_WATCHES.map((w) => ({ key: w.key, lastSeen: `${addDays(todayCt, -1)}T18:00:00Z`, unread: false }));

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const byKey = (readings: ZeroReading[], todayCt: string) =>
  Object.fromEntries(evaluateZeroAlarms(readings, todayCt).map((c) => [c.key, c]));

Deno.test('the 12/6 miss: Online Year clicks last seen 11/28 raise the alarm on the 12/4 digest, not before', () => {
  // The last real Online Year click before the 12/6 fix (#902): 2 checkout-starts on 11/28 (cta_events,
  // non-bot; owner sign-in clicks are not counted). Nothing in the digest said so for 8 days.
  const r = (todayCt: string) => allYesterday(todayCt).map((x) => x.key === 'oy_clicks' ? { ...x, lastSeen: '2026-11-28T22:17:55Z' } : x);
  // 12/3 digest: quiet 11/29-12/2 = 4 days, under the 5-day alarm.
  assertEquals(byKey(r('2026-12-03'), '2026-12-03').zero_oy_clicks.ok, true);
  // 12/4 digest: quiet 11/29-12/3 = 5 days -> alarm, two days before anyone saw it by hand.
  const c = byKey(r('2026-12-04'), '2026-12-04').zero_oy_clicks;
  assertEquals(c.ok, false);
  assertStringIncludes(c.detail, 'No Online Year button clicks for 5 days (last one Nov 28');
  assertStringIncludes(c.detail, 'Something may be broken');
  assert(hasHealthProblem([c]));
});

Deno.test('quiet days count whole Central days through yesterday', () => {
  // 23:30 Central on 12/5 is 05:30Z on 12/6: still a 12/5 visit.
  assertEquals(centralYmd('2026-12-06T05:30:00Z'), '2026-12-05');
  assertEquals(quietDays('2026-12-06T05:30:00Z', '2026-12-07'), 1);
  assertEquals(quietDays('2026-12-06T18:00:00Z', '2026-12-07'), 0);
  assertEquals(quietDays('2026-12-03T18:00:00Z', '2026-12-07'), 3);
  assertEquals(quietDays(null, '2026-12-07'), ZERO_LOOKBACK_DAYS);
});

Deno.test('each watch alarms exactly at its own threshold', () => {
  const today = '2026-12-20';
  for (const w of ZERO_WATCHES) {
    const at = (quiet: number) =>
      byKey(allYesterday(today).map((x) => x.key === w.key ? { ...x, lastSeen: `${addDays(today, -1 - quiet)}T18:00:00Z` } : x), today)[`zero_${w.key}`];
    assertEquals(at(w.alarmDays - 1).ok, true, `${w.key} one day under`);
    assertEquals(at(w.alarmDays).ok, false, `${w.key} at threshold`);
  }
});

Deno.test('thresholds are the ones set from the 90-day counts', () => {
  assertEquals(Object.fromEntries(ZERO_WATCHES.map((w) => [w.key, w.alarmDays])), {
    signups: 3, free_week_sends: 2, oy_visits: 4, oy_clicks: 5, starter_visits: 7, books_visits: 3, shop_clicks: 7,
  });
});

Deno.test('all normal: one green line, no subject flag', () => {
  const checks = evaluateZeroAlarms(allYesterday('2026-12-07'), '2026-12-07');
  assertEquals(checks.length, ZERO_WATCHES.length);
  assert(checks.every((c) => c.ok === true));
  assertEquals(hasHealthProblem(checks), false);
  assertStringIncludes(zeroAlarmsHtml(checks), `All ${ZERO_WATCHES.length} normal`);
  assertEquals(zeroAlarmsTextLines(checks), [`Should not be zero: all ${ZERO_WATCHES.length} normal.`]);
});

Deno.test('a failed read or a missing reading is "could not check", never normal', () => {
  const readings = allYesterday('2026-12-07')
    .filter((r) => r.key !== 'books_visits')
    .map((r) => r.key === 'signups' ? { ...r, unread: true } : r);
  const c = byKey(readings, '2026-12-07');
  assertEquals(c.zero_signups.ok, null);
  assertEquals(c.zero_books_visits.ok, null);
  const checks = Object.values(c);
  assert(hasHealthProblem(checks));
  assertStringIncludes(zeroAlarmsHtml(checks), 'Could not check.');
  assertStringIncludes(zeroAlarmsTextLines(checks)[0], '2 alarms');
});

Deno.test('none in the whole lookback reads as 60+ days, never as a date', () => {
  const c = byKey(allYesterday('2026-12-07').map((r) => r.key === 'signups' ? { ...r, lastSeen: null } : r), '2026-12-07').zero_signups;
  assertEquals(c.ok, false);
  assertStringIncludes(c.detail, `No new sign-ups for ${ZERO_LOOKBACK_DAYS}+ days (none in the last ${ZERO_LOOKBACK_DAYS} days`);
});

Deno.test('alarm text is escaped in the email', () => {
  const html = zeroAlarmsHtml([{ key: 'x', ok: false, detail: '<b>&"' }]);
  assertStringIncludes(html, '&lt;b&gt;&amp;&quot;');
});

// ── Nightly live-data tests (system-health.ts) ──

function healthy(): SystemHealthInput {
  const q = { nurture_email_queue: 0, magnet_email_queue: 0 };
  return {
    recapStatus: 'sent', lastTrendsSent: '2026-12-04', digestFailed30d: 0, failedByQueue: q, oldestFailed: null,
    stuckByQueue: q, stripeProblems: 0, luluProblems: 0, starterProblems: 0, ga4ByStatus: {}, ga4SecretSet: true,
    sampleLinkSpikes: [],
  };
}
const NOW = new Date('2026-12-08T14:00:00Z');
const live = (liveTests: SystemHealthInput['liveTests']) =>
  evaluateSystemHealth({ ...healthy(), liveTests }, '2026-12-07', '2026-12-08', NOW).find((c) => c.key === 'live_tests');

Deno.test('live tests: last night passed = pass', () => {
  assertEquals(live({ conclusion: 'success', createdAt: '2026-12-08T09:15:03Z', url: 'https://github.com/x/runs/1' })?.ok, true);
});

Deno.test('live tests: a failed run is a problem with its link (the guidePages failure hidden 11/24-12/6)', () => {
  const c = live({ conclusion: 'failure', createdAt: '2026-12-08T09:15:03Z', url: 'https://github.com/x/runs/2' });
  assertEquals(c?.ok, false);
  assertStringIncludes(c!.detail, 'did not pass (failure, 2026-12-08): https://github.com/x/runs/2');
});

Deno.test('live tests: a stale run, no run, and an unreadable GitHub are never a pass', () => {
  const old = new Date(NOW.getTime() - (LIVE_TESTS_MAX_AGE_HOURS + 1) * 3_600_000).toISOString();
  const stale = live({ conclusion: 'success', createdAt: old, url: '' });
  assertEquals(stale?.ok, false);
  assertStringIncludes(stale!.detail, 'did not run last night');
  assertEquals(live('none')?.ok, false);
  assertEquals(live(null)?.ok, null);
  assertEquals(live(undefined), undefined); // check not run: no line at all
});

Deno.test('pickLiveTestRun takes the newest FINISHED run, skipping one still going', () => {
  const runs = [
    { status: 'in_progress', conclusion: null, created_at: '2026-12-08T13:59:00Z', html_url: 'u3' },
    { status: 'completed', conclusion: 'failure', created_at: '2026-12-08T09:15:00Z', html_url: 'u2' },
    { status: 'completed', conclusion: 'success', created_at: '2026-12-07T09:15:00Z', html_url: 'u1' },
  ];
  assertEquals(pickLiveTestRun(runs), { conclusion: 'failure', createdAt: '2026-12-08T09:15:00Z', url: 'u2' });
  assertEquals(pickLiveTestRun([]), 'none');
  assertEquals(pickLiveTestRun(undefined), 'none');
  assertEquals(pickLiveTestRun([{ status: 'queued', created_at: '2026-12-08T09:15:00Z' }]), 'none');
});

Deno.test('live tests: ONE missed night is caught (the night before is ~29 h old at the 8 AM digest)', () => {
  // Digest 14:00Z on 12/8; the 12/8 09:15Z run never happened, newest finished = 12/7 09:15Z.
  const c = live({ conclusion: 'success', createdAt: '2026-12-07T09:15:03Z', url: 'u' });
  assertEquals(c?.ok, false);
  assertStringIncludes(c!.detail, 'did not run last night (last run 2026-12-07)');
  // A manual run late yesterday afternoon (~22 h old) still counts.
  assertEquals(live({ conclusion: 'success', createdAt: '2026-12-07T16:00:00Z', url: 'u' })?.ok, true);
});

Deno.test('internal sign-ups never count: same rule as is_internal_person (domains + the testers list)', () => {
  const testers = new Set(['qa.mom@gmail.com']);
  assertEquals(isInternalEmail('Camila@EdenInstitute.health', testers), true);
  assertEquals(isInternalEmail(' e2e+1@example.com ', testers), true);
  assertEquals(isInternalEmail('QA.Mom@gmail.com', testers), true);
  assertEquals(isInternalEmail('family@gmail.com', testers), false);
  assertEquals(isInternalEmail('someone@edeninstitute.health.evil.com', testers), false);
  assertEquals(isInternalEmail(null, testers), false);
});

Deno.test('"before today" is the real Central midnight in winter and in summer', () => {
  assertEquals(centralMidnightIso('2026-12-07'), '2026-12-07T06:00:00.000Z'); // CST, -06:00
  assertEquals(centralMidnightIso('2026-07-04'), '2026-07-04T05:00:00.000Z'); // CDT, -05:00
  assertEquals(centralMidnightIso('2027-03-14'), '2027-03-14T06:00:00.000Z'); // DST starts at 2 AM: midnight is still CST
  assertEquals(centralMidnightIso('2026-11-01'), '2026-11-01T05:00:00.000Z'); // DST ends at 2 AM: midnight is still CDT
});
