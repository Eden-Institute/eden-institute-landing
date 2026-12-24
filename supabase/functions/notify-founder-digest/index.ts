// notify-founder-digest Edge Function
//
// Sends a daily lead-magnet capture digest to hello@edeninstitute.health.
// The open punch list is NOT in this email (founder 2026-11-05: she works the
// punch list every day, so repeating it here was overkill). The System health
// block is what this email is for.
//
// Flow:
//   1. Triggered by Vercel cron at 14:00 UTC (08:00 America/Chicago CST).
//      Cron route at api/cron/notify-founder-digest.ts calls this EF with
//      the SUPABASE_SERVICE_ROLE_KEY in the Authorization header.
//   2. Resolves the digest window: yesterday 00:00 CT → today 00:00 CT
//      (the previous full calendar day in Central Time).
//   3. Claims the day in digest_runs (UNIQUE digest_date) via
//      _shared/digest-run-claim.ts. A day already sent or skipped_zero exits
//      skipped="already_ran"; a day left failed, or pending by a run that died,
//      is taken over and sent. A second Vercel cron at 14:37 UTC
//      (api/cron/notify-founder-digest-retry.ts) re-invokes this so a morning
//      the first run could not finish still goes out.
//      Body {"date":"YYYY-MM-DD"} re-sends a missed past day.
//   4. Calls lead_capture_digest_window RPC to fetch PII rows in the
//      window. Marks the run skipped_zero (no email sent) only when there is
//      nothing at all: no captures, sales, ESA news or health checks.
//   5. Composes the digest HTML — per-magnet counts, the row table, System
//      health, Sales (yesterday + last 7 days, sales.ts), ESA, rail health.
//   6. Sends via Resend to hello@edeninstitute.health.
//   7. UPDATEs the digest_runs row to status='sent' or 'failed'.
//
// Env vars (set in Supabase EF secrets):
//   RESEND_API_KEY               — primary send key (re::send_xxx)
//   SUPABASE_URL                 — https://noeqztssupewjidpvhar.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY    — service-role JWT for RPC + DML
//   FOUNDER_EMAIL                — recipient; defaults to hello@edeninstitute.health
//                                  if unset (override allowed for staging)
//   FROM_EMAIL                   — sender; defaults to hello@edeninstitute.health
//
// Public-callable: no (verify_jwt=true default; cron passes service_role JWT).

// deno-lint-ignore-file no-explicit-any

import { firstEmailSubject, friendly } from '../_shared/weekly-trends-report.ts';
import { HERB_WELCOME } from '../_shared/herb-activity.ts';
import { isServiceRoleRequest, serviceRoleRequired } from '../_shared/require-service-role.ts';
import { pgrstFetch, pgrstReadFetch } from '../_shared/pgrst-retry.ts';
import { addDays, centralToday, claimDigestRun, digestWindow, isRealYmd } from '../_shared/digest-run-claim.ts';
import {
  salesHtml,
  salesTextLines,
  salesTotal,
  tallySales,
  type SalesDeliveryRow,
  type SalesDigest,
  type SalesOrderRow,
} from './sales.ts';
import { dailyLine, type FunnelDay } from '../_shared/wired-funnel.ts';
import { staleCutoff } from '../_shared/wired-staleness.ts';
import {
  evaluateSystemHealth,
  hasHealthProblem,
  LULU_OVERDUE_DAYS,
  pickLiveTestRun,
  STATUS_QUEUES,
  summarizeBrowserErrors,
  systemHealthHtml,
  systemHealthTextLines,
  type HealthCheck,
  type SystemHealthInput,
} from './system-health.ts';
import {
  evaluateZeroAlarms,
  centralMidnightIso,
  isInternalEmail,
  ZERO_LOOKBACK_DAYS,
  zeroAlarmsHtml,
  zeroAlarmsTextLines,
  type ZeroReading,
} from './zero-alarms.ts';
import { listSendCheck, type ListSendRow } from '../_shared/list-send-plan.ts';
import { findSampleLinkSpikes } from './sample-links.ts';
import { checkPrintFileUrl, printFileHost } from '../_shared/print-file-check.ts';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const FOUNDER_EMAIL = Deno.env.get('FOUNDER_EMAIL') ?? 'hello@edeninstitute.health';
const FROM_EMAIL = Deno.env.get('FROM_EMAIL') ?? 'The Eden Institute <hello@edeninstitute.health>';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface CaptureRow {
  email: string;
  first_name: string | null;
  funnel: string;
  source: string;
  entered_at: string;
  source_url: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
}

// ── Sales (2026-09-24, replaces the retired runway line that sat here) ──
// Yesterday and the last 7 days: printed sets and extra notebooks by band, Starter
// Units by band, ESA invoices paid. Sources and exclusions are documented in
// sales.ts. Unlike the other sections a failed read is SHOWN ("could not be read"),
// because a sales line that silently vanishes reads exactly like a day with no sales.
async function fetchSales(
  dayStart: string,
  dayEnd: string,
  weekStart: string,
  esa: EsaDigest | null,
): Promise<SalesDigest | null> {
  try {
    const enc = encodeURIComponent;
    const ordersRes = await sbFetch(
      '/rest/v1/orders?select=customer_email,lookup_key,quantity,created_at,e2e:raw->metadata->>e2e_test,is_internal,' +
        'order_items(quantity,products(sku)),online_year_licenses(kind,band,status)' +
        `&created_at=gte.${enc(weekStart)}&created_at=lt.${enc(dayEnd)}` +
        '&status=not.in.(cancelled,refunded)&order=created_at.asc&limit=2000',
    );
    if (!ordersRes.ok) {
      console.error('notify-founder-digest: sales orders fetch failed', ordersRes.status, await ordersRes.text().catch(() => ''));
      return null;
    }
    const orders: SalesOrderRow[] = await ordersRes.json();
    // ESA Starters only: they write a delivery keyed esa_* with no Stripe order behind it.
    const delRes = await sbFetch(
      '/rest/v1/starter_deliveries?select=email,band,created_at&stripe_checkout_session_id=like.esa_*' +
        `&created_at=gte.${enc(weekStart)}&created_at=lt.${enc(dayEnd)}&limit=2000`,
    );
    if (!delRes.ok) {
      console.error('notify-founder-digest: sales starter_deliveries fetch failed', delRes.status, await delRes.text().catch(() => ''));
      return null;
    }
    const deliveries: SalesDeliveryRow[] = await delRes.json();
    // The founder's own test addresses (public.internal_testers, fix 5b). A failed read is logged and
    // the domain rule still applies; orders carry is_internal regardless.
    let testers = new Set<string>();
    const testRes = await sbFetch('/rest/v1/internal_testers?select=email&limit=500');
    if (testRes.ok) {
      const rows: { email: string | null }[] = await testRes.json();
      testers = new Set(rows.map((r) => (r.email ?? '').trim().toLowerCase()).filter(Boolean));
    } else {
      console.error('notify-founder-digest: internal_testers fetch failed', testRes.status, await testRes.text().catch(() => ''));
    }
    return tallySales(
      orders,
      deliveries,
      { yesterday: esa?.paidYesterday ?? 0, week: esa?.paidLast7 ?? 0 },
      { dayStart, dayEnd, weekStart },
      testers,
    );
  } catch (e) {
    console.error('notify-founder-digest: sales fetch error', e instanceof Error ? e.message : String(e));
    return null;
  }
}

// ── ESA scholarship invoices (added 2026-09-15) ──
// Best-effort, like every section here: null when the esa_invoices table is unreachable.
interface EsaDigest {
  issuedYesterday: number;
  unpaid: number;
  unpaidCents: number;
  paidYesterday: number;
  /** Paid in [weekStart, windowEnd): the digest day plus the six before it. For the Sales section. */
  paidLast7: number;
  awaitingConfirm: number;
  failed: number;
}

async function fetchEsaStatus(windowStart: string, windowEnd: string, weekStart: string): Promise<EsaDigest | null> {
  try {
    const res = await sbFetch('/rest/v1/esa_invoices?is_test=eq.false&select=status,total_cents,created_at,paid_at,fulfilment_status&limit=5000');
    if (!res.ok) return null;
    const rows: { status: string; total_cents: number; created_at: string; paid_at: string | null; fulfilment_status: string }[] = await res.json();
    // Compare as instants: the window carries a -06:00 offset and the rows carry +00:00.
    const ws = Date.parse(windowStart);
    const we = Date.parse(windowEnd);
    const inWindow = (t: string | null) => !!t && Date.parse(t) >= ws && Date.parse(t) < we;
    const unpaid = rows.filter((r) => r.status === 'issued');
    const confirmRes = await sbFetch('/rest/v1/esa_payment_confirmations?used_at=is.null&select=invoice_id&limit=1000');
    const pending = confirmRes.ok ? new Set(((await confirmRes.json()) as { invoice_id: string }[]).map((r) => r.invoice_id)).size : 0;
    return {
      issuedYesterday: rows.filter((r) => inWindow(r.created_at)).length,
      unpaid: unpaid.length,
      unpaidCents: unpaid.reduce((t, r) => t + (r.total_cents ?? 0), 0),
      paidYesterday: rows.filter((r) => inWindow(r.paid_at)).length,
      paidLast7: rows.filter((r) => !!r.paid_at && Date.parse(r.paid_at) >= Date.parse(weekStart) && Date.parse(r.paid_at) < we).length,
      awaitingConfirm: pending,
      failed: rows.filter((r) => r.fulfilment_status === 'failed').length,
    };
  } catch (e) {
    console.error('notify-founder-digest: esa-status fetch error', e instanceof Error ? e.message : String(e));
    return null;
  }
}

// ── Magnet identity mapping ──
// (funnel, source) → human-readable magnet label + welcome email subject.
// Updated in lockstep with resend-waitlist build* dispatch. Since 2026-09-12 the
// legacy 'reserve' source gets the general homeschool welcome
// (buildHomeschoolEmail, "Welcome to Eden's Table"), so it is labeled that way.
// ── Rail health (2026-09-03) ──
// A queue that has stopped draining reports "nothing due" exactly like a healthy
// one, so the digest shows the four liveness numbers per rail (view
// email_queue_health) plus the nightly Resend contact-property sync. Best-effort:
// a failure here never blocks the lead digest.
interface RailHealthRow {
  rail: string;
  overdue: number;
  due_24h: number;
  sent_24h: number;
  failed_24h: number;
}

interface ContactSyncHealth {
  total: number;
  synced_36h: number;
  failed: number;
  last_synced_at: string | null;
}

async function fetchRailHealth(): Promise<{ rails: RailHealthRow[]; sync: ContactSyncHealth | null }> {
  let rails: RailHealthRow[] = [];
  let sync: ContactSyncHealth | null = null;
  try {
    const res = await sbFetch('/rest/v1/email_queue_health?select=rail,overdue,due_24h,sent_24h,failed_24h');
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        rails = rows.map((r) => ({
          rail: String(r.rail),
          overdue: Number(r.overdue ?? 0),
          due_24h: Number(r.due_24h ?? 0),
          sent_24h: Number(r.sent_24h ?? 0),
          failed_24h: Number(r.failed_24h ?? 0),
        }));
      }
    } else {
      console.error('notify-founder-digest: email_queue_health fetch failed', res.status);
    }
  } catch (e) {
    console.error('notify-founder-digest: email_queue_health error', e instanceof Error ? e.message : String(e));
  }
  try {
    // ~1,600 rows; the table is one row per reachable contact.
    const res = await sbFetch('/rest/v1/resend_contact_state?select=state_hash,synced_at&limit=5000', {
      headers: { Range: '0-4999', 'Range-Unit': 'items' },
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        const cutoff = Date.now() - 36 * 60 * 60 * 1000;
        let synced36h = 0;
        let failed = 0;
        let last: string | null = null;
        for (const r of rows) {
          const t = typeof r.synced_at === 'string' ? r.synced_at : null;
          if (t && new Date(t).getTime() >= cutoff) synced36h++;
          if (typeof r.state_hash === 'string' && r.state_hash.startsWith('FAILED:')) failed++;
          if (t && (!last || t > last)) last = t;
        }
        sync = { total: rows.length, synced_36h: synced36h, failed, last_synced_at: last };
      }
    } else {
      console.error('notify-founder-digest: resend_contact_state fetch failed', res.status);
    }
  } catch (e) {
    console.error('notify-founder-digest: resend_contact_state error', e instanceof Error ? e.message : String(e));
  }
  return { rails, sync };
}

// ── System health (2026-10-30, system-health.ts says why) ──
// The server-side GA4 purchase path (PR #679) went live 2026-10-29; payments
// recorded before it carry no ga4_status by design, so they are not counted.
const GA4_PATH_LIVE = '2026-10-29T04:00:00Z';

/** Row count from PostgREST's Content-Range ("0-0/12", "*\/0"); null when unreadable. */
async function countRows(path: string): Promise<{ n: number; rows: any[] } | null> {
  try {
    const res = await sbFetch(path, { headers: { Prefer: 'count=exact' } });
    if (!res.ok) {
      console.error('notify-founder-digest: health read failed', path.split('?')[0], res.status);
      return null;
    }
    const n = Number((res.headers.get('content-range') ?? '').split('/')[1]);
    const rows = await res.json().catch(() => []);
    return Number.isFinite(n) ? { n, rows: Array.isArray(rows) ? rows : [] } : null;
  } catch (e) {
    console.error('notify-founder-digest: health read error', path.split('?')[0], e instanceof Error ? e.message : String(e));
    return null;
  }
}

/**
 * (L5, 2026-11-11) Read the first bytes of every print file Lulu would download. Rows with a
 * printable_id set by hand are skipped: Lulu prints those from its stored copy, not the link.
 * null when lulu_printables cannot be read (a check that cannot see is not a pass).
 */
async function checkLuluPrintFiles(): Promise<SystemHealthInput['luluFiles']> {
  const res = await countRows('/rest/v1/lulu_printables?select=band,book_key,title,interior_url,cover_url,printable_id&limit=200');
  if (!res) return null;
  const targets: { label: string; url: string }[] = [];
  for (const r of res.rows) {
    if (r?.printable_id) continue;
    const name = typeof r?.title === 'string' && r.title ? r.title : `${r?.band ?? 'sprouts'}/${r?.book_key ?? '?'}`;
    if (typeof r?.interior_url === 'string' && r.interior_url) targets.push({ label: `${name} (inside pages)`, url: r.interior_url });
    if (typeof r?.cover_url === 'string' && r.cover_url) targets.push({ label: `${name} (cover)`, url: r.cover_url });
  }
  const results = await Promise.all(targets.map(async (t) => ({ ...t, r: await checkPrintFileUrl(t.url, { timeoutMs: 15_000 }) })));
  for (const x of results.filter((x) => x.r.state !== 'ok')) {
    console.error('notify-founder-digest: print file', x.r.state, x.label, printFileHost(x.url), x.r.detail);
  }
  return {
    checked: results.length,
    bad: results.filter((x) => x.r.state === 'bad').map((x) => `${x.label}: ${x.r.detail}`),
    unreachable: results.filter((x) => x.r.state === 'unreachable').map((x) => `${x.label}: ${x.r.detail}`),
  };
}

// (L2, 2026-12-07, AUDIT CADENCE v2) The nightly live-data test job. The repo is public, so the
// runs list needs no token; GITHUB_READ_TOKEN is used when set (higher rate limit). null = GitHub
// could not be read (a check that cannot see is not a pass).
const LIVE_TESTS_RUNS_URL =
  'https://api.github.com/repos/Eden-Institute/eden-institute-landing/actions/workflows/nightly-live.yml/runs?branch=main&per_page=10';

async function fetchLiveTestRun(): Promise<SystemHealthInput['liveTests']> {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'eden-founder-digest',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const token = Deno.env.get('GITHUB_READ_TOKEN');
    if (token) headers.Authorization = `Bearer ${token}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    const res = await fetch(LIVE_TESTS_RUNS_URL, { headers, signal: ctl.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) {
      console.error('notify-founder-digest: live tests read failed', res.status);
      await res.body?.cancel();
      return null;
    }
    const body = await res.json();
    return pickLiveTestRun(body?.workflow_runs);
  } catch (e) {
    console.error('notify-founder-digest: live tests read error', e instanceof Error ? e.message : String(e));
    return null;
  }
}

/**
 * (L2, 2026-12-07, AUDIT CADENCE v2) The newest row before today (Central time) for each
 * "should not be zero" number (zero-alarms.ts). Bot rows are left out; sign-ups leave out
 * internal testers. A failed read is `unread`, never a pass.
 */
async function fetchZeroReadings(todayCt: string): Promise<ZeroReading[]> {
  // Real Central midnight (not the fixed -06:00 window), so summer days start at 00:00 CDT.
  const before = encodeURIComponent(centralMidnightIso(todayCt));
  const since = encodeURIComponent(centralMidnightIso(addDays(todayCt, -ZERO_LOOKBACK_DAYS)));
  // Plain reads, no count=exact: only the newest row is needed, not a count over 60 days.
  const readRows = async (path: string): Promise<any[] | null> => {
    try {
      const res = await sbFetch(path);
      if (!res.ok) {
        console.error('notify-founder-digest: zero read failed', path.split('?')[0], res.status);
        return null;
      }
      const rows = await res.json();
      return Array.isArray(rows) ? rows : null;
    } catch (e) {
      console.error('notify-founder-digest: zero read error', path.split('?')[0], e instanceof Error ? e.message : String(e));
      return null;
    }
  };
  const newest = async (key: string, table: string, col: string, filter: string): Promise<ZeroReading> => {
    const rows = await readRows(`/rest/v1/${table}?${filter}&${col}=gte.${since}&${col}=lt.${before}&select=${col}&order=${col}.desc&limit=1`);
    if (!rows) return { key, lastSeen: null, unread: true };
    const v = rows[0]?.[col];
    return { key, lastSeen: typeof v === 'string' ? v : null, unread: false };
  };
  const signups = async (): Promise<ZeroReading> => {
    const [rows, testers] = await Promise.all([
      readRows(`/rest/v1/waitlist_signups?entered_at=gte.${since}&entered_at=lt.${before}&select=email,entered_at&order=entered_at.desc&limit=200`),
      readRows('/rest/v1/internal_testers?select=email&limit=500'),
    ]);
    if (!rows || !testers) return { key: 'signups', lastSeen: null, unread: true };
    const internal = new Set<string>(testers.map((t: { email?: string }) => (t.email ?? '').trim().toLowerCase()));
    const real = rows.find((r: { email?: string }) => !isInternalEmail(r.email, internal));
    return { key: 'signups', lastSeen: typeof real?.entered_at === 'string' ? real.entered_at : null, unread: false };
  };
  // /online-year/sign-in is the reader for families who already bought (sign-in, print notebook,
  // mark done, portfolio clicks): owners, not buying interest, so it counts toward neither number.
  const human = 'is_bot=not.is.true';
  return await Promise.all([
    signups(),
    newest('free_week_sends', 'magnet_email_queue', 'sent_at', 'status=eq.sent'),
    newest('oy_visits', 'page_views', 'occurred_at', `${human}&path=like./online-year*&path=not.like./online-year/sign-in*`),
    newest('oy_clicks', 'cta_events', 'occurred_at', `${human}&or=(cta.ilike.*online-year*,and(path.like./online-year*,path.not.like./online-year/sign-in*))`),
    // Bots INCLUDED on purpose: the page's own JavaScript writes these rows, so none at all = the pages broke.
    newest('oy_pages_alive', 'page_views', 'occurred_at', 'path=like./online-year*&path=not.like./online-year/sign-in*'),
    newest('starter_visits', 'page_views', 'occurred_at', `${human}&path=like./starter*`),
    newest('books_visits', 'page_views', 'occurred_at', `${human}&or=(path.like./books*,path.like./back-to-eden*)`),
    newest('shop_clicks', 'cta_events', 'occurred_at', `${human}&or=(path.like./starter*,path.like./books*,path.like./back-to-eden*)`),
  ]);
}

async function fetchSystemHealthInput(digestDate: string, todayCt: string, now: Date): Promise<SystemHealthInput> {
  const iso = (msAgo: number) => encodeURIComponent(new Date(now.getTime() - msAgo).toISOString());
  const HOUR = 3_600_000;
  const queues = STATUS_QUEUES;
  const ga4Since = new Date(Math.max(now.getTime() - 7 * 24 * HOUR, Date.parse(GA4_PATH_LIVE))).toISOString();
  const day = digestWindow(digestDate);

  const [recap, trends, digestFailed, failed, stuck, stripe, lulu, starter, payments, sampleServes, luluUnpaid, luluOverdue, luluFiles, clientErrors] = await Promise.all([
    countRows(`/rest/v1/recap_runs?recap_date=eq.${digestDate}&select=status&limit=1`),
    countRows('/rest/v1/weekly_trends_runs?status=eq.sent&select=run_date&order=run_date.desc&limit=1'),
    countRows(`/rest/v1/digest_runs?status=eq.failed&digest_date=gte.${addDays(todayCt, -30)}&select=digest_date&limit=1`),
    Promise.all(queues.map((q) => countRows(`/rest/v1/${q}?status=eq.failed&select=scheduled_for&order=scheduled_for.asc&limit=1`))),
    Promise.all(queues.map((q) => countRows(`/rest/v1/${q}?status=eq.pending&scheduled_for=lt.${iso(24 * HOUR)}&select=id&limit=1`))),
    countRows(`/rest/v1/stripe_events?received_at=gte.${iso(30 * 24 * HOUR)}&or=(error.not.is.null,and(processed_at.is.null,received_at.lt.${iso(HOUR)}))&select=event_id&limit=1`),
    countRows(`/rest/v1/lulu_jobs?status=not.in.(submitted,cancelled)&created_at=lt.${iso(HOUR)}&select=id&limit=1`),
    countRows(`/rest/v1/starter_deliveries?status=not.in.(sent,skipped)&created_at=lt.${iso(HOUR)}&select=id&limit=1`),
    countRows(`/rest/v1/payments?is_internal=is.false&status=in.(paid,refunded)&created_at=gte.${encodeURIComponent(ga4Since)}&select=ga4_status&limit=1000`),
    // Every sample download on the digest day, with the holder of a per-recipient key.
    countRows(
      '/rest/v1/partner_sample_serves?select=key_id,visitor_hash,partner_sample_keys(email,name,revoked_at)' +
        `&served_at=gte.${encodeURIComponent(day.windowStart)}&served_at=lt.${encodeURIComponent(day.windowEnd)}&limit=10000`,
    ),
    // (L4, 2026-11-11) Print orders Lulu holds as UNPAID an hour after they were sent.
    countRows(`/rest/v1/orders?lulu_status=eq.UNPAID&status=not.in.(cancelled,refunded)&lulu_submitted_at=lt.${iso(HOUR)}&select=order_number&limit=20`),
    // (L4) Print orders at Lulu longer than LULU_OVERDUE_DAYS and still not shipped.
    countRows(
      `/rest/v1/orders?lulu_print_job_id=not.is.null&shipped_at=is.null&status=in.(ready_to_fulfill,in_production)` +
        `&lulu_submitted_at=lt.${iso(LULU_OVERDUE_DAYS * 24 * HOUR)}&select=order_number&limit=20`,
    ),
    // (L5) Every print-file link still hands out a PDF.
    checkLuluPrintFiles().catch((e) => {
      console.error('notify-founder-digest: print file check failed', e instanceof Error ? e.message : String(e));
      return null;
    }),
    // (L2, 2026-11-17) Errors reported from visitors' browsers on the digest day
    // (client_errors, written by record_client_error from src/lib/clientErrorBeacon.ts).
    countRows(
      '/rest/v1/client_errors?select=kind,message,path,fn,status,visitor_hash' +
        `&occurred_at=gte.${encodeURIComponent(day.windowStart)}&occurred_at=lt.${encodeURIComponent(day.windowEnd)}` +
        '&order=occurred_at.desc&limit=500',
    ),
  ]);
  // (Wired W10) Approved curricula not verified in 6 months (never verified counts too).
  const wiredCut = encodeURIComponent(staleCutoff(now).toISOString());
  const wiredStale = await countRows(`/rest/v1/wired_curricula?approved=eq.true&or=(last_verified_at.is.null,last_verified_at.lt.${wiredCut})&select=id&limit=1`);
  // (L2 N6, 2026-12-02) The Wired quiz/pilot emails: no status column, so their own two counts.
  // Failed = gave up after its tries (failed_at) and not closed (skipped_reason); stuck = still unsent
  // a day past its send time (the drain stopped). Same meaning as the status queues above.
  const [wiredFailed, wiredStuck] = await Promise.all([
    countRows('/rest/v1/wired_email_queue?failed_at=not.is.null&sent_at=is.null&skipped_reason=is.null&select=scheduled_for&order=scheduled_for.asc&limit=1'),
    countRows(`/rest/v1/wired_email_queue?sent_at=is.null&failed_at=is.null&skipped_reason=is.null&scheduled_for=lt.${iso(24 * HOUR)}&select=id&limit=1`),
  ]);

  const failedByQueue: Record<string, number | null> = {};
  const stuckByQueue: Record<string, number | null> = {};
  let oldestFailed: string | null = null;
  queues.forEach((q, i) => {
    failedByQueue[q] = failed[i]?.n ?? null;
    stuckByQueue[q] = stuck[i]?.n ?? null;
    const first = failed[i]?.rows?.[0]?.scheduled_for;
    if (typeof first === 'string' && (!oldestFailed || first < oldestFailed)) oldestFailed = first;
  });
  failedByQueue.wired_email_queue = wiredFailed?.n ?? null;
  stuckByQueue.wired_email_queue = wiredStuck?.n ?? null;
  const wiredFirst: unknown = wiredFailed?.rows?.[0]?.scheduled_for;
  const earliest = [oldestFailed as string | null, typeof wiredFirst === 'string' ? wiredFirst : null]
    .filter((v): v is string => v !== null)
    .sort()[0];
  oldestFailed = earliest ?? null;

  let ga4ByStatus: Record<string, number> | null = null;
  if (payments) {
    ga4ByStatus = {};
    for (const p of payments.rows) {
      const s = typeof p.ga4_status === 'string' && p.ga4_status ? p.ga4_status : 'none';
      ga4ByStatus[s] = (ga4ByStatus[s] ?? 0) + 1;
    }
  }

  return {
    recapStatus: typeof recap?.rows?.[0]?.status === 'string' ? recap.rows[0].status : null,
    recapUnread: recap === null,
    lastTrendsSent: typeof trends?.rows?.[0]?.run_date === 'string' ? trends.rows[0].run_date : null,
    trendsUnread: trends === null,
    digestFailed30d: digestFailed?.n ?? null,
    failedByQueue,
    oldestFailed,
    stuckByQueue,
    stripeProblems: stripe?.n ?? null,
    luluProblems: lulu?.n ?? null,
    starterProblems: starter?.n ?? null,
    luluUnpaid: luluUnpaid?.n ?? null,
    luluOverdue: luluOverdue?.n ?? null,
    luluFiles,
    ga4ByStatus,
    ga4SecretSet: !!Deno.env.get('GA4_MP_API_SECRET'),
    sampleLinkSpikes: sampleServes ? findSampleLinkSpikes(sampleServes.rows) : null,
    browserErrors: clientErrors ? summarizeBrowserErrors(clientErrors.rows, clientErrors.n) : null,
    wiredStale: wiredStale ? wiredStale.n : null,
    liveTests: await fetchLiveTestRun(),
  };
}

function magnetLabel(funnel: string, source: string): {
  magnet: string;
  welcomeSubject: string;
} {
  if (funnel === 'quiz_funnel') {
    return {
      magnet: 'Constitution Quiz',
      welcomeSubject: 'Your Constitution Assessment',
    };
  }
  if (funnel === 'homeschool') {
    if (source === 'sprouts_magnet') {
      return {
        magnet: 'Homeschool · Sprouts (K-2) Magnet',
        welcomeSubject: 'Sprouts Week 1 (Lavender) — Your Free Preview',
      };
    }
    if (source === 'seedlings_magnet') {
      return {
        magnet: 'Homeschool · Seedlings (3-5) Magnet',
        welcomeSubject: 'Seedlings Week 1 (Elderberry) — Your Free Preview',
      };
    }
    if (source === 'reserve') {
      return {
        magnet: "Homeschool · Eden's Table (legacy reserve source)",
        welcomeSubject: "Welcome to Eden's Table",
      };
    }
    return {
      magnet: 'Homeschool · General CTA',
      welcomeSubject: "Eden's Table Waitlist (legacy copy)",
    };
  }
  if (funnel === 'edens_table') {
    // Every live Eden's Table sign-up lands here, so name what she asked for, in the Friday trends email's words.
    return { magnet: friendly(funnel, source), welcomeSubject: firstEmailSubject(source) };
  }
  if (funnel === 'herb_activity') {
    // 2026-12-23: the weekly herb activity email (its own list; never the Friday list).
    return {
      magnet: 'Weekly herb activity · Email sign-up',
      welcomeSubject: HERB_WELCOME.subject,
    };
  }
  if (funnel === 'podcast') {
    return {
      magnet: 'Tales & Table Talk · Podcast Waitlist',
      welcomeSubject: "You're on the list for Tales & Table Talk",
    };
  }
  if (funnel === 'course_tier2') {
    return {
      magnet: 'Tier 2 (Root) · Waitlist',
      welcomeSubject: 'Tier 2 / Root Waitlist',
    };
  }
  if (funnel === 'app_beta') {
    return {
      magnet: 'Apothecary App · Beta Waitlist',
      welcomeSubject: 'Apothecary App Beta',
    };
  }
  if (funnel === 'community') {
    return {
      magnet: 'Community Waitlist',
      welcomeSubject: 'Community Welcome',
    };
  }
  return {
    magnet: `${funnel} · ${source}`,
    welcomeSubject: '(uncategorized)',
  };
}

function esc(s: string | null | undefined): string {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLocal(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function buildDigestEmail(
  rows: CaptureRow[],
  digestDate: string,
  sales: SalesDigest | null,
  health: { rails: RailHealthRow[]; sync: ContactSyncHealth | null } = { rails: [], sync: null },
  esa: EsaDigest | null = null,
  systemChecks: HealthCheck[] = [],
  wiredDay: FunnelDay | null = null,
  zeroChecks: HealthCheck[] = [],
): {
  subject: string;
  html: string;
  text: string;
} {
  // ── Group by magnet for the headline counts ──
  const byMagnet = new Map<string, { count: number; welcomeSubject: string }>();
  for (const r of rows) {
    const { magnet, welcomeSubject } = magnetLabel(r.funnel, r.source);
    const cur = byMagnet.get(magnet);
    if (cur) cur.count += 1;
    else byMagnet.set(magnet, { count: 1, welcomeSubject });
  }
  const magnetSummary = Array.from(byMagnet.entries())
    .sort((a, b) => b[1].count - a[1].count);

  const total = rows.length;
  const baseSubject = total > 0
    ? `${total} new lead${total === 1 ? '' : 's'} — ${digestDate} · Eden Institute`
    : `No new leads — ${digestDate} · Eden Institute`;
  // A "should not be zero" alarm flags the subject the same way: silence is the failure it watches for.
  const subject = hasHealthProblem(systemChecks) || hasHealthProblem(zeroChecks) ? `System check needs you · ${baseSubject}` : baseSubject;

  // ── HTML ──
  const summaryRows = magnetSummary.map(([magnet, info]) => `
    <tr>
      <td style="padding:8px 12px;border-bottom:1px solid #E8E0D0;font-family:Georgia,serif;font-size:14px;color:#1C3A2E;">
        ${esc(magnet)}
      </td>
      <td style="padding:8px 12px;border-bottom:1px solid #E8E0D0;font-family:Georgia,serif;font-size:14px;color:#1C3A2E;text-align:right;font-weight:bold;">
        ${info.count}
      </td>
      <td style="padding:8px 12px;border-bottom:1px solid #E8E0D0;font-family:Georgia,serif;font-size:12px;color:#6B6560;font-style:italic;">
        sent: "${esc(info.welcomeSubject)}"
      </td>
    </tr>
  `).join('');

  const detailRows = rows.map((r) => {
    const { magnet, welcomeSubject } = magnetLabel(r.funnel, r.source);
    const utmBits = [
      r.utm_source ? `utm_source=${r.utm_source}` : '',
      r.utm_campaign ? `utm_campaign=${r.utm_campaign}` : '',
    ].filter(Boolean).join(' · ');
    return `
      <tr>
        <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:#1C3A2E;vertical-align:top;">
          ${esc(r.email)}<br><span style="font-size:11px;color:#6B6560;">${esc(r.first_name ?? '(no name)')}</span>
        </td>
        <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:#1C3A2E;vertical-align:top;">
          ${esc(magnet)}<br><span style="font-size:11px;color:#6B6560;">welcome: ${esc(welcomeSubject)}</span>
        </td>
        <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:12px;color:#6B6560;vertical-align:top;white-space:nowrap;">
          ${esc(formatLocal(r.entered_at))}
        </td>
        <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:11px;color:#6B6560;vertical-align:top;">
          ${utmBits ? esc(utmBits) : '<span style="color:#A8A29A;">direct</span>'}
        </td>
      </tr>
    `;
  }).join('');

  const capturesBlock = total > 0 ? `
<p style="font-family:Georgia,serif;font-size:24px;color:#1C3A2E;margin:8px 0 24px 0;font-weight:bold;">
  ${total} new lead${total === 1 ? '' : 's'} captured
</p>

<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:0 0 8px 0;">By magnet</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:24px;">
<thead>
<tr style="background:#F5F0E8;">
<th style="padding:8px 12px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Magnet</th>
<th style="padding:8px 12px;text-align:right;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Count</th>
<th style="padding:8px 12px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Welcome email sent</th>
</tr>
</thead>
<tbody>${summaryRows}</tbody>
</table>

<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:0 0 8px 0;">All captures</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:24px;">
<thead>
<tr style="background:#F5F0E8;">
<th style="padding:8px 10px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Subscriber</th>
<th style="padding:8px 10px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Magnet · Welcome</th>
<th style="padding:8px 10px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Captured (CT)</th>
<th style="padding:8px 10px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Attribution</th>
</tr>
</thead>
<tbody>${detailRows}</tbody>
</table>
` : `
<p style="font-family:Georgia,serif;font-size:18px;color:#1C3A2E;margin:8px 0 24px 0;">No new leads captured yesterday.</p>
`;

  // ── Sales: yesterday and the last 7 days (sales.ts) ──
  const salesSection = salesHtml(sales);
  // ── Wired quiz: yesterday's counts (W10; left out on an all-zero day, so the dark quiz adds nothing) ──
  const wired = dailyLine(wiredDay);

  // ── ESA scholarship invoices ──
  const esaMoney = (c: number) => `$${(c / 100).toFixed(2)}`;
  const esaAlert = esa && (esa.awaitingConfirm > 0 || esa.failed > 0);
  const esaSection = esa && (esa.unpaid > 0 || esa.issuedYesterday > 0 || esa.paidYesterday > 0 || esaAlert) ? `
<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:16px 0 8px 0;">ESA invoices</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:8px;">
<tr><td style="padding:10px 12px;background:#F5F0E8;border-left:3px solid ${esaAlert ? '#8B2E2E' : '#C9A84C'};font-family:Georgia,serif;font-size:14px;color:#1C3A2E;">
${esa.issuedYesterday} issued yesterday · ${esa.paidYesterday} paid yesterday · ${esa.unpaid} waiting on payment (${esaMoney(esa.unpaidCents)})
${esa.awaitingConfirm > 0 ? `<br><strong style="color:#8B2E2E;">${esa.awaitingConfirm} payment${esa.awaitingConfirm === 1 ? '' : 's'} waiting for your Confirm paid tap (check your email).</strong>` : ''}
${esa.failed > 0 ? `<br><strong style="color:#8B2E2E;">${esa.failed} paid invoice${esa.failed === 1 ? '' : 's'} failed fulfilment.</strong>` : ''}
</td></tr>
</table>
` : '';

  // ── Rail health: the four queues + the Resend contact sync ──
  const railLabel: Record<string, string> = {
    nurture_email_queue: 'Quiz drip (nurture_email_queue)',
    magnet_email_queue: 'Homeschool magnet (magnet_email_queue)',
    launch_email_queue: 'Starter series (launch_email_queue)',
    buyer_email_queue: 'Buyer track (buyer_email_queue)',
  };
  const railRows = health.rails.map((r) => {
    const bad = r.overdue > 0 || r.failed_24h > 0;
    const color = bad ? '#8B2E2E' : '#1C3A2E';
    return `
    <tr>
      <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:${color};">${esc(railLabel[r.rail] ?? r.rail)}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:${color};text-align:right;font-weight:${r.overdue > 0 ? 'bold' : 'normal'};">${r.overdue}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:#1C3A2E;text-align:right;">${r.due_24h}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:#1C3A2E;text-align:right;">${r.sent_24h}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #F0EAD8;font-family:Georgia,serif;font-size:13px;color:${color};text-align:right;font-weight:${r.failed_24h > 0 ? 'bold' : 'normal'};">${r.failed_24h}</td>
    </tr>`;
  }).join('');
  const syncLine = health.sync
    ? (() => {
        const s = health.sync!;
        const stale = s.synced_36h === 0;
        const color = stale || s.failed > 0 ? '#8B2E2E' : '#1C3A2E';
        const when = s.last_synced_at ? formatLocal(s.last_synced_at) : 'never';
        return `<p style="font-family:Georgia,serif;font-size:13px;color:${color};margin:8px 0 0 0;">Resend contact properties: ${s.total} contacts tracked, ${s.synced_36h} written in the last 36h, ${s.failed} failing, last write ${esc(when)} CT.${stale ? ' <strong>The nightly sync did not run.</strong>' : ''}</p>`;
      })()
    : '';
  const railSection = health.rails.length > 0 ? `
<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:2px;color:#C9A84C;text-transform:uppercase;margin:16px 0 8px 0;">Email rails</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:4px;">
<thead>
<tr style="background:#F5F0E8;">
<th style="padding:8px 10px;text-align:left;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Rail</th>
<th style="padding:8px 10px;text-align:right;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Overdue</th>
<th style="padding:8px 10px;text-align:right;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Due 24h</th>
<th style="padding:8px 10px;text-align:right;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Sent 24h</th>
<th style="padding:8px 10px;text-align:right;font-family:Georgia,serif;font-size:11px;letter-spacing:1px;color:#6B6560;text-transform:uppercase;border-bottom:2px solid #C9A84C;">Failed 24h</th>
</tr>
</thead>
<tbody>${railRows}</tbody>
</table>
<p style="font-family:Georgia,serif;font-size:11px;color:#6B6560;margin:4px 0 0 0;font-style:italic;">Overdue = pending more than an hour past its send time. Any number other than 0 there means the drain is not running.</p>
${syncLine}
` : '';

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#F5F0E8;font-family:Georgia,serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="720" cellpadding="0" cellspacing="0" style="max-width:720px;width:100%;background:#FFFFFF;">

<tr><td style="background:#1C3A2E;padding:28px 24px;text-align:center;">
<div style="font-family:Georgia,serif;font-size:13px;font-weight:bold;letter-spacing:4px;color:#C9A84C;text-transform:uppercase;">THE EDEN INSTITUTE</div>
<div style="font-family:Georgia,serif;font-size:14px;color:#F5F0E8;font-style:italic;padding-top:6px;">Daily Lead Digest</div>
</td></tr>

<tr><td style="padding:24px;">
<p style="font-family:Georgia,serif;font-size:14px;color:#3D3832;margin:0 0 4px 0;">Digest for <strong>${esc(digestDate)}</strong> (America/Chicago)</p>
${capturesBlock}
${systemHealthHtml(systemChecks)}
${zeroAlarmsHtml(zeroChecks)}
${salesSection}
${wired ? wired.html : ''}
${esaSection}
${railSection}

<p style="font-family:Georgia,serif;font-size:12px;color:#6B6560;margin:24px 0 0 0;font-style:italic;">
  Live analytics dashboard: ask in Cowork — "show me the lead-magnet dashboard" (artifact stays current).
</p>
</td></tr>

<tr><td style="background:#F5F0E8;padding:18px;text-align:center;font-family:Georgia,serif;font-size:11px;color:#6B6560;">
The Eden Institute · edeninstitute.health · automated daily digest
</td></tr>

</table></td></tr></table></body></html>`;

  const lines: string[] = [];
  if (total > 0) {
    lines.push(
      `${total} new lead${total === 1 ? '' : 's'} — ${digestDate} (CT)`,
      '',
      'By magnet:',
      ...magnetSummary.map(([m, info]) => `  ${info.count}\t${m}  →  sent: "${info.welcomeSubject}"`),
      '',
      'All captures:',
      ...rows.map((r) => {
        const { magnet } = magnetLabel(r.funnel, r.source);
        return `  ${formatLocal(r.entered_at)}\t${r.email}\t${magnet}`;
      }),
    );
  } else {
    lines.push(`No new leads — ${digestDate} (CT)`);
  }
  if (systemChecks.length > 0) lines.push('', ...systemHealthTextLines(systemChecks));
  if (zeroChecks.length > 0) lines.push('', ...zeroAlarmsTextLines(zeroChecks));
  lines.push('', ...salesTextLines(sales));
  if (wired) lines.push('', wired.text);
  if (esa && (esa.unpaid > 0 || esa.issuedYesterday > 0 || esa.paidYesterday > 0 || esa.awaitingConfirm > 0 || esa.failed > 0)) {
    lines.push(
      '',
      `ESA invoices: ${esa.issuedYesterday} issued yesterday, ${esa.paidYesterday} paid yesterday, ${esa.unpaid} waiting on payment ($${(esa.unpaidCents / 100).toFixed(2)})` +
        (esa.awaitingConfirm > 0 ? `; ${esa.awaitingConfirm} WAITING FOR YOUR CONFIRM TAP` : '') +
        (esa.failed > 0 ? `; ${esa.failed} FAILED FULFILMENT` : ''),
    );
  }
  if (health.rails.length > 0) {
    lines.push(
      '',
      'Email rails (overdue / due 24h / sent 24h / failed 24h):',
      ...health.rails.map((r) => `  ${r.overdue} / ${r.due_24h} / ${r.sent_24h} / ${r.failed_24h}\t${railLabel[r.rail] ?? r.rail}`),
    );
    if (health.sync) {
      lines.push(
        `  Resend contact properties: ${health.sync.total} tracked, ${health.sync.synced_36h} written in 36h, ${health.sync.failed} failing` +
          (health.sync.synced_36h === 0 ? ' — NIGHTLY SYNC DID NOT RUN' : ''),
      );
    }
  }
  const text = lines.join('\n');

  return { subject, html, text };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// pgrstFetch repeats a gateway 504 on reads and PATCHes; the idempotency INSERT
// is sent once. The 2026-09-12 digest never went out because a 504 hit the RPC
// and then the PATCH that should have marked the run failed.
async function sbFetch(
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof pgrstFetch = pgrstFetch,
): Promise<Response> {
  const headers = {
    'apikey': SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    ...(init.headers ?? {}),
  };
  return fetchImpl(`${SUPABASE_URL}${path}`, { ...init, headers });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Internal cron worker: only the service role (via the Vercel cron) may invoke.
  if (!isServiceRoleRequest(req)) return serviceRoleRequired(corsHeaders);

  try {
    if (!RESEND_API_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('notify-founder-digest: missing env vars', {
        hasResend: !!RESEND_API_KEY,
        hasSbUrl: !!SUPABASE_URL,
        hasSbKey: !!SUPABASE_SERVICE_ROLE_KEY,
      });
      return json(500, { error: 'Server configuration error' });
    }

    // ── Resolve the digest day: yesterday in America/Chicago ──
    // Or {"date":"YYYY-MM-DD"} to re-send a missed past day (service role only,
    // checked above). Window = [day 00:00, next day 00:00) at the fixed -06:00
    // every digest has used, so a re-send counts the same leads.
    const nowUtc = new Date();
    const todayCt = centralToday(nowUtc);
    let digestDate = addDays(todayCt, -1);
    const payload = await req.json().catch(() => ({})) as { date?: unknown };
    if (payload && payload.date !== undefined) {
      if (typeof payload.date !== 'string' || !isRealYmd(payload.date) || payload.date >= todayCt) {
        return json(400, { error: 'date must be a past Central-time day as YYYY-MM-DD' });
      }
      digestDate = payload.date;
    }
    const { windowStart: windowStartCt, windowEnd: windowEndCt } = digestWindow(digestDate);

    // ── Claim the day ──
    // One run sends each day. A day left failed, or pending by a run that died,
    // is taken over (see _shared/digest-run-claim.ts). The 14:37 UTC retry pass
    // relies on this to finish a morning the 14:00 run could not.
    const claim = await claimDigestRun((p, i) => sbFetch(p, i), {
      digestDate,
      windowStart: windowStartCt,
      windowEnd: windowEndCt,
      now: nowUtc,
    });
    if (claim.kind === 'skip') {
      console.log(`notify-founder-digest: ${digestDate} ${claim.reason} (row status ${claim.status}), skipping`);
      return json(200, { skipped: claim.reason, status: claim.status, digest_date: digestDate });
    }
    if (claim.kind === 'error') {
      console.error('notify-founder-digest: could not claim digest_runs row', claim.detail);
      return json(500, { error: 'Failed to claim digest_runs row', detail: claim.detail });
    }
    if (claim.takeover) {
      console.log(`notify-founder-digest: took over ${digestDate} (previous run ${claim.takeover})`);
    }
    const digestRunId = claim.id;

    // ── Fetch capture rows via RPC ──
    // Declared VOLATILE (so PostgREST needs a POST) but the body only SELECTs
    // waitlist_signups, so it is safe to repeat after a 504: pgrstReadFetch.
    const rpcRes = await sbFetch('/rest/v1/rpc/lead_capture_digest_window', {
      method: 'POST',
      body: JSON.stringify({
        p_window_start: windowStartCt,
        p_window_end: windowEndCt,
      }),
    }, pgrstReadFetch);
    if (!rpcRes.ok) {
      const errText = await rpcRes.text().catch(() => '');
      console.error('notify-founder-digest: RPC failed', rpcRes.status, errText);
      await sbFetch(`/rest/v1/digest_runs?id=eq.${digestRunId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'failed',
          error_message: `RPC failed: ${errText.slice(0, 500)}`,
          completed_at: new Date().toISOString(),
        }),
      });
      return json(500, { error: 'RPC fetch failed' });
    }
    const rows: CaptureRow[] = await rpcRes.json();

    // ── Rail health (best-effort) ──
    const health = await fetchRailHealth();

    // ── ESA invoices (best-effort) ──
    // The Sales week is the digest day plus the six before it, on the same -06:00 bounds.
    const weekStartCt = digestWindow(addDays(digestDate, -6)).windowStart;
    const esa = await fetchEsaStatus(windowStartCt, windowEndCt, weekStartCt);

    // ── Sales (null = the read failed, and the email says so) ──
    const sales = await fetchSales(windowStartCt, windowEndCt, weekStartCt, esa);

    // ── System health (best-effort; an unreadable check shows as "could not check") ──
    const systemChecks = evaluateSystemHealth(await fetchSystemHealthInput(digestDate, todayCt, nowUtc), digestDate, todayCt, nowUtc);

    // ── List emails (2026-12-23): list-send alerts on its own, except when it never runs ──
    const listSends = await sbFetch(`/rest/v1/list_sends?status=in.(scheduled,sending,held,sent)&updated_at=gte.${encodeURIComponent(new Date(nowUtc.getTime() - 60 * 86_400_000).toISOString())}&select=name,status,scheduled_at,held_reason,finished_at,list_send_batches(status)&list_send_batches.status=eq.unknown&or=(finished_at.is.null,finished_at.gte.${encodeURIComponent(new Date(nowUtc.getTime() - 2 * 86_400_000).toISOString())})&limit=100`)
      .then(async (r) => (r.ok ? ((await r.json()) as ListSendRow[]) : null)).catch(() => null);
    systemChecks.push(listSendCheck(listSends, nowUtc.getTime()));

    // ── Should not be zero (AUDIT CADENCE v2; best-effort, an unreadable number shows as "could not check") ──
    const zeroChecks = evaluateZeroAlarms(await fetchZeroReadings(todayCt), todayCt);

    // ── Zero path: skip only when there is nothing at all to tell the founder ──
    // The punch list used to keep this email coming every morning. It is gone
    // (2026-11-05), so the System health block does that job now: a day with
    // health checks still sends, and a missing email means the digest itself broke.
    const esaNeedsFounder = !!esa && (esa.awaitingConfirm > 0 || esa.failed > 0 || esa.issuedYesterday > 0 || esa.paidYesterday > 0);
    const salesYesterday = !!sales && salesTotal(sales.yesterday) > 0;
    if ((!rows || rows.length === 0) && systemChecks.length === 0 && !esaNeedsFounder && !salesYesterday && !hasHealthProblem(systemChecks) && !hasHealthProblem(zeroChecks)) {
      await sbFetch(`/rest/v1/digest_runs?id=eq.${digestRunId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'skipped_zero',
          captures_count: 0,
          completed_at: new Date().toISOString(),
        }),
      });
      console.log(`notify-founder-digest: nothing to report for ${digestDate} — no email sent`);
      return json(200, { sent: false, reason: 'nothing_to_report', digest_date: digestDate });
    }

    // ── Build + send digest ──
    const captureRows: CaptureRow[] = Array.isArray(rows) ? rows : [];
    // ── Wired quiz counts for the digest day (W10, best-effort: a failed read just leaves the line out) ──
    let wiredDay: FunnelDay | null = null;
    try {
      const wr = await sbFetch(`/rest/v1/wired_funnel_daily?day=eq.${digestDate}&select=*&limit=1`);
      if (wr.ok) wiredDay = ((await wr.json()) as FunnelDay[])[0] ?? null;
      else console.error('notify-founder-digest: wired funnel read failed', wr.status);
    } catch (e) {
      console.error('notify-founder-digest: wired funnel read error', e instanceof Error ? e.message : String(e));
    }
    const { subject, html, text } = buildDigestEmail(captureRows, digestDate, sales, health, esa, systemChecks, wiredDay, zeroChecks);

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: FOUNDER_EMAIL,
        subject,
        html,
        text,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => '');
      console.error('notify-founder-digest: Resend send failed', resendRes.status, errText);
      await sbFetch(`/rest/v1/digest_runs?id=eq.${digestRunId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'failed',
          captures_count: captureRows.length,
          error_message: `Resend ${resendRes.status}: ${errText.slice(0, 500)}`,
          completed_at: new Date().toISOString(),
        }),
      });
      return json(502, { error: 'Resend send failed', detail: errText });
    }

    const resendData = await resendRes.json().catch(() => ({}));
    console.log(`notify-founder-digest: sent ${digestDate} digest`, JSON.stringify({ resendId: resendData?.id, count: captureRows.length }));

    await sbFetch(`/rest/v1/digest_runs?id=eq.${digestRunId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'sent',
        captures_count: captureRows.length,
        completed_at: new Date().toISOString(),
      }),
    });

    return json(200, {
      sent: true,
      digest_date: digestDate,
      captures_count: captureRows.length,
      resend_id: resendData?.id ?? null,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('notify-founder-digest: unhandled error', msg, err);
    return json(500, { error: 'Unhandled exception', detail: msg });
  }
});
