// supabase/functions/notify-founder-digest/system-health.ts
//
// The digest's System health block (2026-10-30, founder goal for the monthly
// System cleanup: "nothing fails silently").
//
// WHY. Each line here is a check the monthly cleanup runs by hand. Run every morning
// instead, a failure reaches the founder the next day rather than at month end. The
// first cleanup found two failures nobody had seen:
//   - 74 queue emails that failed between May and September and were never closed.
//     The Email rails table only counts failures from the last 24 hours, so after
//     their first day they showed nowhere.
//   - GA4_MP_API_SECRET was never set, so stripe-webhook marks every sale
//     skipped_no_secret and GA4 records no purchases at all (PR #679 moved purchase
//     reporting to the server; the browser no longer sends it).
//
// index.ts reads the counts (fetchSystemHealthInput); this file only decides what
// they mean and renders them, so deno test runs it with no network.
//
// A count that could not be read is null and shows as "could not be checked", never
// as a pass: a check that cannot see is not a healthy check.

import { describeSpike, type SampleLinkSpike } from './sample-links.ts';

export interface SystemHealthInput {
  /** recap_runs.status for the digest day; null when no row exists. */
  recapStatus: string | null;
  /** True when the recap_runs read itself failed. */
  recapUnread?: boolean;
  /** Newest weekly_trends_runs.run_date with status 'sent' (YYYY-MM-DD); null when none or unread. */
  lastTrendsSent: string | null;
  trendsUnread?: boolean;
  /** digest_runs rows left 'failed' in the last 30 days. */
  digestFailed30d: number | null;
  /** status='failed' rows per queue, any age. */
  failedByQueue: Record<string, number | null>;
  /** Oldest scheduled_for among the failed rows (ISO); null when none or unread. */
  oldestFailed: string | null;
  /** status='pending' rows more than 24 hours past scheduled_for, per queue. */
  stuckByQueue: Record<string, number | null>;
  /** stripe_events from the last 30 days with an error, or not processed after an hour. */
  stripeProblems: number | null;
  /** lulu_jobs neither submitted nor cancelled an hour after they were created. */
  luluProblems: number | null;
  /** starter_deliveries not sent an hour after they were created. */
  starterProblems: number | null;
  /** (L4, 2026-11-11) Print orders Lulu holds as UNPAID more than an hour after they were
   *  sent. Lulu does not print an unpaid job. Absent = the check is not run. */
  luluUnpaid?: number | null;
  /** (L4) Print orders sent to Lulu more than LULU_OVERDUE_DAYS ago and still not shipped. */
  luluOverdue?: number | null;
  /** (L5) Every print-file URL in lulu_printables, read for its first bytes. null when the
   *  table could not be read; absent = the check is not run. */
  luluFiles?: { checked: number; bad: string[]; unreachable: string[] } | null;
  /** Real payments recorded since the GA4 server path went live, by ga4_status ('none' = never attempted). */
  ga4ByStatus: Record<string, number> | null;
  /** Whether GA4_MP_API_SECRET is set. Edge Function secrets are project-wide, so the
   *  digest sees the same value stripe-webhook does, and catches a missing key before
   *  the first sale is lost rather than after. */
  ga4SecretSet: boolean;
  /** Partner sample links opened from an unusual number of places on the digest day
   *  (sample-links.ts); null when partner_sample_serves could not be read. */
  sampleLinkSpikes: SampleLinkSpike[] | null;
  /** (L2, 2026-11-17) Errors reported from visitors' browsers on the digest day
   *  (client_errors, src/lib/clientErrorBeacon.ts). null when the table could not be read;
   *  absent = the check is not run. */
  browserErrors?: BrowserErrorSummary | null;
  /** (Wired W10, 2026-11-20) Approved Wired quiz curricula not verified in 6 months (spec section 12): the count
   *  only, never the list (her 11/5 rule). null when unread; absent = the check is not run. */
  wiredStale?: number | null;
  /** (L2, 2026-12-07, AUDIT CADENCE v2) The newest finished run of the nightly live-data tests
   *  (.github/workflows/nightly-live.yml), picked by pickLiveTestRun. 'none' = no finished run
   *  found; null = GitHub could not be read; absent = the check is not run. */
  liveTests?: LiveTestRun | 'none' | null;
}

/** One GitHub Actions run of the nightly live-data tests, as the digest reads it. */
export interface LiveTestRun {
  /** 'success', 'failure', 'cancelled', 'timed_out', ... */
  conclusion: string | null;
  /** ISO time the run started. */
  createdAt: string;
  /** The run's page on GitHub. */
  url: string;
}

/** A run older than this did not run last night. The job runs at 09:15 UTC and the digest at about
 *  14:00 UTC, so last night's run is ~5 h old and the night before's ~29 h: 26 h tells them apart
 *  (36 h let one missed night read as "passed"; L2 review of #908). */
export const LIVE_TESTS_MAX_AGE_HOURS = 26;

/** The newest FINISHED run from the GitHub API's workflow_runs list (newest first). A run still
 *  going is passed over, so a manual run at 7:59 AM does not hide last night's result. */
export function pickLiveTestRun(runs: unknown): LiveTestRun | 'none' {
  if (!Array.isArray(runs)) return 'none';
  const done = runs
    .filter((r) => r && r.status === 'completed' && typeof r.created_at === 'string')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!done) return 'none';
  return {
    conclusion: typeof done.conclusion === 'string' ? done.conclusion : null,
    createdAt: done.created_at,
    url: typeof done.html_url === 'string' ? done.html_url : '',
  };
}

/** One client_errors row, as the digest reads it. */
export interface BrowserErrorRow {
  kind?: string | null;
  message?: string | null;
  path?: string | null;
  fn?: string | null;
  status?: number | null;
  visitor_hash?: string | null;
}

export interface BrowserErrorSummary {
  /** Reports on the digest day (the exact count, not only the rows read). */
  total: number;
  /** Different visitors among the rows read. */
  people: number;
  /** The most frequent errors, at most three, as "message" on /path. */
  top: Array<{ label: string; n: number }>;
}

/** Group the day's reports by message and page, most frequent first. Pure, so deno test runs it. */
export function summarizeBrowserErrors(rows: BrowserErrorRow[], total: number): BrowserErrorSummary {
  const counts = new Map<string, number>();
  const people = new Set<string>();
  for (const r of rows) {
    const msg = (r.message ?? '').trim() || '(no message)';
    const label = `"${msg.length > 120 ? `${msg.slice(0, 117)}...` : msg}" on ${r.path || '/'}`;
    counts.set(label, (counts.get(label) ?? 0) + 1);
    if (r.visitor_hash) people.add(r.visitor_hash);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([label, n]) => ({ label, n }));
  return { total: Math.max(total, rows.length), people: people.size, top };
}

export interface HealthCheck {
  key: string;
  /** true = pass, false = problem, null = could not be checked. */
  ok: boolean | null;
  detail: string;
  /** A pass worth a grey line (zero-alarms.ts noteUnless): shown, never an alarm or a subject flag. */
  note?: boolean;
}

/** Queue table name -> the plain name the founder knows it by. */
export const QUEUE_LABEL: Record<string, string> = {
  nurture_email_queue: 'quiz emails',
  magnet_email_queue: 'free-week emails',
  launch_email_queue: 'launch emails',
  buyer_email_queue: 'buyer emails',
  followup_email_queue: 'follow-up emails',
  founding_family_queue: 'Founding Family emails',
  wired_email_queue: 'Wired quiz emails',
};

/** The queues with a `status` column ('pending' / 'failed'), read by one shared query each.
 *  wired_email_queue is shaped differently (sent_at / failed_at / skipped_reason, no status),
 *  so the digest counts it with its own two queries (L2 deep audit area 6, N6, 2026-12-02). */
export const STATUS_QUEUES = Object.keys(QUEUE_LABEL).filter((q) => q !== 'wired_email_queue');

/** ga4_status values that mean GA4 did NOT get a sale it should have. Every other
 *  skip is deliberate and documented in _shared/ga4-mp.ts (test mode, internal,
 *  declined cookies, a receipt its checkout row reports, an unmatched refund). */
const GA4_PROBLEM = new Set(['none', 'failed', 'skipped_no_secret']);
const GA4_PROBLEM_LABEL: Record<string, string> = {
  none: 'never reported',
  failed: 'GA4 refused',
  skipped_no_secret: 'GA4 key missing',
};

function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000);
}

function sumOrNull(m: Record<string, number | null>): number | null {
  let total = 0;
  for (const v of Object.values(m)) {
    if (v === null) return null;
    total += v;
  }
  return total;
}

function perQueue(m: Record<string, number | null>): string {
  return Object.entries(m)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([q, n]) => `${QUEUE_LABEL[q] ?? q} ${n}`)
    .join(', ');
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** (L4) Past jobs went from sent to shipped in 5 to 13 days (2-day production delay, then
 *  3 to 11 days at the printer); past 14 days something is wrong. */
export const LULU_OVERDUE_DAYS = 14;

/** The checks, in the order the founder reads them. `digestDate` is the Central-time
 *  day the digest covers (yesterday); `todayCt` is today in Central time. */
export function evaluateSystemHealth(input: SystemHealthInput, digestDate: string, todayCt: string, now: Date = new Date()): HealthCheck[] {
  const checks: HealthCheck[] = [];

  // Evening recap: the 01:00 UTC run writes one row per Central-time day.
  if (input.recapUnread) {
    checks.push({ key: 'recap', ok: null, detail: 'Evening recap: could not be checked.' });
  } else if (input.recapStatus === 'sent') {
    checks.push({ key: 'recap', ok: true, detail: `Evening recap went out for ${digestDate}.` });
  } else {
    checks.push({ key: 'recap', ok: false, detail: `Evening recap for ${digestDate} did not go out (${input.recapStatus ?? 'no run recorded'}).` });
  }

  // Weekly trends: Fridays. Eight days of slack covers a Friday digest that runs
  // a few seconds before that morning's trends email.
  if (input.trendsUnread) {
    checks.push({ key: 'trends', ok: null, detail: 'Weekly trends email: could not be checked.' });
  } else if (input.lastTrendsSent && daysBetween(input.lastTrendsSent, todayCt) <= 8) {
    checks.push({ key: 'trends', ok: true, detail: `Weekly trends email last went out ${input.lastTrendsSent}.` });
  } else {
    checks.push({ key: 'trends', ok: false, detail: `Weekly trends email has not gone out since ${input.lastTrendsSent ?? 'it began'}.` });
  }

  if (input.digestFailed30d === null) {
    checks.push({ key: 'digest', ok: null, detail: 'Earlier daily digests: could not be checked.' });
  } else if (input.digestFailed30d === 0) {
    checks.push({ key: 'digest', ok: true, detail: 'No daily digest failed in the last 30 days.' });
  } else {
    checks.push({ key: 'digest', ok: false, detail: `${plural(input.digestFailed30d, 'daily digest')} in the last 30 days failed and never went out.` });
  }

  const failed = sumOrNull(input.failedByQueue);
  if (failed === null) {
    checks.push({ key: 'failed_emails', ok: null, detail: 'Failed emails: could not be checked.' });
  } else if (failed === 0) {
    checks.push({ key: 'failed_emails', ok: true, detail: 'No automated email is sitting failed.' });
  } else {
    const oldest = input.oldestFailed ? `, oldest ${input.oldestFailed.slice(0, 10)}` : '';
    checks.push({
      key: 'failed_emails',
      ok: false,
      detail: `${plural(failed, 'automated email')} failed and ${failed === 1 ? 'was' : 'were'} never closed (${perQueue(input.failedByQueue)}${oldest}). Ask Claude to review them: retry or close each one.`,
    });
  }

  const stuck = sumOrNull(input.stuckByQueue);
  if (stuck === null) {
    checks.push({ key: 'stuck_emails', ok: null, detail: 'Waiting emails: could not be checked.' });
  } else if (stuck === 0) {
    checks.push({ key: 'stuck_emails', ok: true, detail: 'No email is waiting more than a day past its send time.' });
  } else {
    checks.push({ key: 'stuck_emails', ok: false, detail: `${plural(stuck, 'email')} ${stuck === 1 ? 'is' : 'are'} more than a day past ${stuck === 1 ? 'its' : 'their'} send time (${perQueue(input.stuckByQueue)}).` });
  }

  const money: Array<[string, number | null, string, string]> = [
    ['stripe', input.stripeProblems, 'Stripe payment notices', 'Stripe payment notice'],
    ['lulu', input.luluProblems, 'Lulu print orders', 'Lulu print order'],
    ['starter', input.starterProblems, 'Starter Unit downloads', 'Starter Unit download'],
  ];
  for (const [key, n, many, one] of money) {
    if (n === null) checks.push({ key, ok: null, detail: `${many}: could not be checked.` });
    else if (n === 0) checks.push({ key, ok: true, detail: `${many}: nothing failed or stuck.` });
    else checks.push({ key, ok: false, detail: `${plural(n, one, many.toLowerCase())} failed or stuck. A customer may be waiting.` });
  }

  // (L4, 2026-11-11) After a job reaches Lulu nothing else watches it: an order Lulu holds
  // as UNPAID, or one that never ships, used to sit at in_production with nobody told.
  if (input.luluUnpaid !== undefined || input.luluOverdue !== undefined) {
    const u = input.luluUnpaid ?? null;
    const o = input.luluOverdue ?? null;
    if (u === null || o === null) {
      checks.push({ key: 'lulu_printer', ok: null, detail: 'Lulu print orders at the printer: could not be checked.' });
    } else if (u === 0 && o === 0) {
      checks.push({ key: 'lulu_printer', ok: true, detail: 'Lulu print orders at the printer: none on hold, none overdue.' });
    } else {
      const parts: string[] = [];
      if (u > 0) {
        parts.push(`${plural(u, 'print order')} on hold at Lulu as UNPAID. Lulu will not print ${u === 1 ? 'it' : 'them'} until the payment is fixed in your Lulu account.`);
      }
      if (o > 0) {
        parts.push(`${plural(o, 'print order')} sent to Lulu more than ${LULU_OVERDUE_DAYS} days ago and still not shipped. Look ${o === 1 ? 'it' : 'them'} up in your Lulu account.`);
      }
      checks.push({ key: 'lulu_printer', ok: false, detail: parts.join(' ') });
    }
  }

  // (L5) Lulu downloads every print file from its link on every order, so a dead link
  // stays hidden until a sale fails (the Dropbox outage, 2026-11-04).
  if (input.luluFiles !== undefined) {
    const f = input.luluFiles;
    const list = (xs: string[]) => xs.slice(0, 5).join('; ') + (xs.length > 5 ? `; and ${xs.length - 5} more` : '');
    if (f === null) {
      checks.push({ key: 'lulu_files', ok: null, detail: 'Lulu print files: could not be checked.' });
    } else if (f.bad.length > 0) {
      checks.push({
        key: 'lulu_files',
        ok: false,
        detail: `${plural(f.bad.length, 'Lulu print file')} would not download as a PDF: ${list(f.bad)}. The next print order for that book will fail until the link in lulu_printables is fixed.`,
      });
    } else if (f.unreachable.length > 0) {
      checks.push({ key: 'lulu_files', ok: null, detail: `Lulu print files: ${plural(f.unreachable.length, 'file')} did not answer the check (${list(f.unreachable)}).` });
    } else {
      checks.push({ key: 'lulu_files', ok: true, detail: `Lulu print files: all ${f.checked} answer as PDFs.` });
    }
  }

  if (!input.ga4SecretSet) {
    checks.push({
      key: 'ga4',
      ok: false,
      detail: 'The Google Analytics sales key (GA4_MP_API_SECRET) is not set, so no sale reaches Google Analytics. Ask Claude for the steps to create it.',
    });
  } else if (input.ga4ByStatus === null) {
    checks.push({ key: 'ga4', ok: null, detail: 'Sales reported to Google Analytics: could not be checked.' });
  } else {
    const missing = Object.entries(input.ga4ByStatus).filter(([s, n]) => GA4_PROBLEM.has(s) && n > 0);
    const total = missing.reduce((a, [, n]) => a + n, 0);
    if (total === 0) {
      checks.push({ key: 'ga4', ok: true, detail: 'Every sale in the last 7 days reached Google Analytics (or was skipped on purpose).' });
    } else {
      const why = missing.map(([s, n]) => `${GA4_PROBLEM_LABEL[s] ?? s} ${n}`).join(', ');
      checks.push({ key: 'ga4', ok: false, detail: `${plural(total, 'sale')} in the last 7 days did not reach Google Analytics (${why}).` });
    }
  }

  // Partner sample links (punch #244): a link opened from many places in one day has
  // probably been posted publicly. A link already turned off is reported, not flagged.
  if (input.sampleLinkSpikes === null) {
    checks.push({ key: 'sample_links', ok: null, detail: 'Partner sample links: could not be checked.' });
  } else {
    const open = input.sampleLinkSpikes.filter((s) => !s.revoked);
    const closed = input.sampleLinkSpikes.filter((s) => s.revoked);
    if (open.length === 0) {
      const note = closed.map((s) => ` ${describeSpike(s, digestDate)}`).join('');
      checks.push({ key: 'sample_links', ok: true, detail: `Partner sample links: none opened from an unusual number of places on ${digestDate}.${note}` });
    } else {
      checks.push({ key: 'sample_links', ok: false, detail: open.map((s) => describeSpike(s, digestDate)).join(' ') });
    }
  }

  // (L2, 2026-11-17) Errors in visitors' browsers. A buy button or form that broke before its
  // request reached the server used to leave no trace anywhere (area 16 finding E1).
  if (input.browserErrors !== undefined) {
    const b = input.browserErrors;
    if (b === null) {
      checks.push({ key: 'browser_errors', ok: null, detail: "Errors in visitors' browsers: could not be checked." });
    } else if (b.total === 0) {
      checks.push({ key: 'browser_errors', ok: true, detail: `No errors reported from visitors' browsers on ${digestDate}.` });
    } else {
      const top = b.top.map((t) => `${t.label} (${t.n})`).join('; ');
      checks.push({
        key: 'browser_errors',
        ok: false,
        detail: `The website hit ${plural(b.total, 'error')} in visitors' browsers on ${digestDate} (${plural(b.people, 'person', 'people')}): ${top}. Ask Claude to look into ${b.total === 1 ? 'it' : 'them'}.`,
      });
    }
  }

  // (Wired W10) One count-only line; the re-verify rows themselves are on the punch list.
  if (input.wiredStale !== undefined) {
    if (input.wiredStale === null) checks.push({ key: 'wired_stale', ok: null, detail: 'Wired quiz curricula: could not be checked.' });
    else if (input.wiredStale === 0) checks.push({ key: 'wired_stale', ok: true, detail: 'Wired quiz curricula: none past 6 months.' });
    else checks.push({ key: 'wired_stale', ok: false, detail: `${input.wiredStale} ${input.wiredStale === 1 ? 'curriculum' : 'curricula'} past 6 months.` });
  }

  // (L2, 2026-12-07, AUDIT CADENCE v2) The nightly run of every test WITH the live data. The PR gate
  // runs without the keys, so a test that reads live rows shows there only as "skipped": the guide
  // pages test failed on live data from 11/24 to 12/6 and every gate stayed green.
  if (input.liveTests !== undefined) {
    const r = input.liveTests;
    if (r === null) {
      checks.push({ key: 'live_tests', ok: null, detail: 'Nightly live-data tests: could not be checked (GitHub did not answer).' });
    } else if (r === 'none') {
      checks.push({ key: 'live_tests', ok: false, detail: 'Nightly live-data tests: no finished run found. Ask Claude to check the nightly-live job on GitHub.' });
    } else {
      const ageH = (now.getTime() - Date.parse(r.createdAt)) / 3_600_000;
      const when = r.createdAt.slice(0, 10);
      if (!(ageH <= LIVE_TESTS_MAX_AGE_HOURS)) {
        checks.push({ key: 'live_tests', ok: false, detail: `Nightly live-data tests did not run last night (last run ${when}). Ask Claude to check the nightly-live job on GitHub.` });
      } else if (r.conclusion === 'success') {
        checks.push({ key: 'live_tests', ok: true, detail: 'Nightly live-data tests passed.' });
      } else {
        checks.push({
          key: 'live_tests',
          ok: false,
          detail: `Nightly live-data tests did not pass (${r.conclusion ?? 'no result'}, ${when})${r.url ? `: ${r.url}` : ''}. Ask Claude to look into it.`,
        });
      }
    }
  }

  return checks;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** One block for the email. All passing: a single green line. Otherwise the problems
 *  first, in red, then a short count of what passed. */
export function systemHealthHtml(checks: HealthCheck[]): string {
  if (checks.length === 0) return '';
  const problems = checks.filter((c) => c.ok !== true);
  const passed = checks.length - problems.length;
  const label = `<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:16px 0 8px 0;">System health</p>`;
  if (problems.length === 0) {
    return `${label}
<p style="font-family:Georgia,serif;font-size:13px;color:#1C3A2E;margin:0 0 8px 0;">All ${checks.length} checks passed: scheduled emails, failed and waiting emails, Stripe, Lulu (orders and print files), Starter downloads, sales reaching Google Analytics, partner sample links, errors in visitors' browsers, and the nightly live-data tests.</p>`;
  }
  const items = problems.map((c) =>
    `<li style="margin:0 0 6px 0;">${c.ok === null ? '<strong>Could not check.</strong> ' : ''}${esc(c.detail)}</li>`
  ).join('');
  return `${label}
<ul style="font-family:Georgia,serif;font-size:13px;color:#8B2E2E;margin:0 0 6px 0;padding-left:18px;">${items}</ul>
<p style="font-family:Georgia,serif;font-size:12px;color:#6B6560;margin:0 0 8px 0;">${passed} of ${checks.length} checks passed.</p>`;
}

export function systemHealthTextLines(checks: HealthCheck[]): string[] {
  if (checks.length === 0) return [];
  const problems = checks.filter((c) => c.ok !== true);
  if (problems.length === 0) return ['System health: all ' + checks.length + ' checks passed.'];
  return [
    `System health: ${problems.length} problem${problems.length === 1 ? '' : 's'} (${checks.length - problems.length} of ${checks.length} passed)`,
    ...problems.map((c) => `  ${c.ok === null ? 'COULD NOT CHECK: ' : 'PROBLEM: '}${c.detail}`),
  ];
}

/** True when any check failed or could not run: the digest subject says so. */
export function hasHealthProblem(checks: HealthCheck[]): boolean {
  return checks.some((c) => c.ok !== true);
}
