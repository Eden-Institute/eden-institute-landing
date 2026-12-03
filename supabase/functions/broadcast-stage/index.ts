// supabase/functions/broadcast-stage/index.ts
//
// Resend BROADCASTS for the homeschool list (founder decision 2026-10-14: list emails move
// from list-announce to Resend Broadcasts from Fri Oct 30, to use what the Marketing plan
// pays for: scheduling, per-Broadcast stats, and Resend's own unsubscribe handling).
//
// WHY THIS WAS SAFE ONLY FROM 2026-10-14: a Broadcast skips a contact only when Resend's
// own `unsubscribed` flag is set. Our opt-outs live in Postgres, so until PR #635 pushed
// every one of them to Resend (contact-properties-sync, mode sync_unsubscribes), a
// Broadcast would have mailed people who had left. Run scripts/resend_unsub_sync.py
// --apply before scheduling any Broadcast, then re-stage.
//
// WHO GETS IT is decided in Postgres, not in Resend: public.broadcast_audience(name)
// returns the exact set, with list-announce's rules (opt-outs, kit families, the 90-day quiet
// pause; since 2026-10-16 no new-family pause, so Fridays run alongside the nurture), or, for
// 'everyone', the whole list less opt-outs. Every audience also carries the founder address
// (2026-10-16: she watches each Friday arrive in hello@). This function copies that set into a STATIC
// Resend segment and keeps it equal: `stage` adds the missing and removes anyone who has
// since left the audience (opted out, bought, ...). Every add is logged in
// public.broadcast_stage_members, so staging is resumable and never adds twice.
//
// Modes (POST JSON, service role only; verify_jwt pinned true in supabase/config.toml):
//   preview  { audience?, segment? }       counts per audience; with segment, what `stage` would do.
//   stage    { audience, segment, batch? } converge segment "Broadcast: ..." to the audience.
//                                          Repeat until remaining is 0.
//   create   { segment, name, subject, html, campaign, content, topic? }
//            create (or update, if a DRAFT of that name exists) a Broadcast. Sends nothing.
//            topic (a key of _shared/email-topics.ts, punch #22) scopes it to that topic, so
//            families who unticked it are skipped; refused if the topic is not in Resend.
//   proof    { name, subject, html, campaign, content }
//            send the same email as a real Broadcast to the "Founder proof" segment, whose
//            only member is the founder address from app_settings (refuses otherwise).
//            Founder law 2026-10-14: every nurture email is read in her inbox first.
//   schedule { broadcast_id, audience, confirm_name, scheduled_at }
//            the ONLY call here that mails families. Refuses unless confirm_name is the
//            Broadcast's exact name, it is still a draft, its segment is a "Broadcast: "
//            segment that holds exactly the audience right now, and scheduled_at is 15
//            minutes to 31 days out. Cancel = delete the Broadcast before it goes (Resend
//            dashboard, or DELETE /broadcasts/{id}). Once any EMAIL_TOPICS topic exists in
//            Resend it also refuses a Broadcast with no topic, which would ignore choices.
//   refresh_due {}
//            hourly, from Vercel cron api/cron/refresh-broadcasts (founder decision
//            2026-10-14: schedule ahead, refresh automatically). For every Broadcast SCHEDULED
//            to send within the next 26 hours, re-stage its segment from the audience recorded
//            for it in public.broadcast_segments (written by `stage`), at most once every 6
//            hours. Adds families who became eligible, removes anyone who opted out or bought.
//            Sends nothing and schedules nothing.
//            2026-11-16 (Lane 2 area 7, founder tap "Yes, build + ship both"):
//            B1: FIRST pushes every opt-out Resend has not been told about (unsubscribed:true,
//            logged in resend_unsubscribe_sync, up to OPTOUT_PUSH_PER_RUN), so a family who
//            leaves through our link is skipped by the next Broadcast within the hour; and a
//            list gets one more refresh inside the last 90 minutes before its send.
//            B2: a refresh that cannot run (Resend list errors, a database error, a missing
//            audience, an unreadable Broadcast, failed adds/removes, an opt-out that keeps
//            failing) answers 500 and emails the founder, at most once per 6 hours.
//   inspect  { broadcast_id }
//            read-only: one Broadcast's status, scheduled_at, topic_id, subject, from, reply_to and
//            the SHA-256 + length of its HTML, to prove an edit left the approved email unchanged.
//   topics   { create? }
//            each _shared/email-topics.ts topic as Resend has it (id, opt_in/opt_out, public/
//            private). With create: true, creates any missing one opt_in + public (punch #22).
//            Never changes an existing topic. Sends nothing.
//   status {}
//            read-only: every Broadcast with its status, scheduled_at and sent_at, for the wrap
//            check that emails fire when they should (scripts/email_health_check.py, founder
//            2026-10-16). Sends, stages and schedules nothing.
//
// Placeholders Resend fills per contact: {{{contact.first_name|there}}} and
// {{{RESEND_UNSUBSCRIBE_URL}}} (required; checked). Copy rule: no em dashes (checked).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { addContactToSegment, ensureSegments, removeContactFromSegment } from '../_shared/resend-contacts.ts';
import { tagEmailHtml } from '../_shared/email-utm.ts';
import { resolveFounderEmail } from '../_shared/founder-identity.ts';
import { EMAIL_TOPICS, type EmailTopicKey, isEmailTopicKey } from '../_shared/email-topics.ts';
import { isServiceRoleRequest, serviceRoleRequired } from '../_shared/require-service-role.ts';
import {
  BROADCAST_AUDIENCES,
  BROADCAST_SEGMENT_PREFIX,
  type BroadcastAudience,
  checkBroadcastHtml,
  checkScheduledAt,
  dueForRefresh,
  isBroadcastAudience,
  isBroadcastSegmentName,
  needsRefresh,
  OPTOUT_PUSH_PER_RUN,
  optOutPushOutcome,
  optOutsToPush,
  parseResendTime,
  planStage,
  PROOF_SEGMENT,
  REFRESH_EVERY_MS,
  refreshAlertKey,
  refreshAlertText,
  refreshProblemAlerts,
  type StageLogRow,
  type StageStatus,
} from '../_shared/broadcast-stage-plan.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Segments, contacts and Broadcasts need a FULL-ACCESS key. RESEND_API_KEY is the send-only
// key (GET /contacts answered 401 with it, 2026-10-14); RESEND_CONTACTS_KEY is the full one,
// the same key _shared/resend-contacts.ts uses.
const RESEND_KEY = Deno.env.get('RESEND_CONTACTS_KEY') ?? Deno.env.get('RESEND_API_KEY') ?? '';
const RESEND_MASTER_AUDIENCE_ID =
  Deno.env.get('RESEND_MASTER_AUDIENCE_ID') ?? Deno.env.get('RESEND_AUDIENCE_ID') ?? '';
const API = 'https://api.resend.com';

const FROM = 'Camila at The Eden Institute <hello@edeninstitute.health>';
const REPLY_TO = 'hello@edeninstitute.health';
const PAGE = 1000; // PostgREST caps at 1000 rows per request
const DEFAULT_BATCH = 300;
const MAX_BATCH = 500;
const WRITE_SPACING_MS = 200; // same pace as contact-properties-sync
const TIME_BUDGET_MS = 100_000; // stop well inside the wall-clock limit; call again to continue
// The hourly refresh stays short (the cron forwarder waits on it, and a Vercel edge route must
// answer within ~25 s); an unfinished segment is simply picked up again next hour, because
// last_refreshed_at is only set once it is done. Counted from the start of the run, so the
// opt-out push (its own smaller budget) and the founder alert (5 s cap) fit inside it.
const REFRESH_TIME_BUDGET_MS = 18_000;
const OPTOUT_PUSH_BUDGET_MS = 5_000;
const ALERT_TIMEOUT_MS = 5_000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const admin = () => createClient(SUPABASE_URL, SERVICE_KEY);
type Db = ReturnType<typeof admin>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function resendHeaders(): HeadersInit {
  return { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' };
}

async function resend(path: string, init: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const res = await fetch(`${API}${path}`, { ...init, headers: resendHeaders() });
  const body = await res.json().catch(() => null) as Record<string, unknown> | null;
  return { status: res.status, body };
}

// B3 (2026-12-02, Lane 2 area 7, founder tap "Fix it tonight"): Resend allows 10 requests per
// second per team. With 9 Broadcasts scheduled, refresh_due read each one back to back and then
// listed the segments: 11 calls in ~1 s, so GET /segments answered 429 every hour from 01:05Z
// and no list was refreshed. Reads are now spaced, and a read that still gets 429 waits and is
// tried once more.
const READ_SPACING_MS = 150;
const RATE_LIMIT_WAIT_MS = 2000;

/** A GET to Resend, tried once more after a short wait when Resend answers 429. */
async function resendRead(path: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const r = await resend(path);
  if (r.status !== 429) return r;
  await sleep(RATE_LIMIT_WAIT_MS);
  return resend(path);
}

/** ensureSegments, run once more after a short wait when the segment list hit Resend's rate limit. */
async function ensureSegmentsRetry(names: readonly string[]): ReturnType<typeof ensureSegments> {
  const first = await ensureSegments(names);
  const limited = first.failed.some((f) => f.status === 429 || f.body.includes(' 429'));
  if (!limited) return first;
  await sleep(RATE_LIMIT_WAIT_MS);
  return ensureSegments(names);
}

/**
 * The Resend id of each topic in EMAIL_TOPICS that exists, by exact name (punch #22).
 * Throws when the topic list cannot be read: a Broadcast must never be created or scheduled
 * on a guess about whether families' choices exist.
 */
async function liveTopicIds(): Promise<Map<EmailTopicKey, string>> {
  const r = await resend('/topics?limit=100');
  if (r.status !== 200 || !Array.isArray(r.body?.data)) throw new Error(`GET /topics ${r.status}`);
  const byName = new Map((r.body.data as Array<{ id?: string; name?: string }>).map((t) => [String(t.name ?? ''), String(t.id ?? '')]));
  const out = new Map<EmailTopicKey, string>();
  for (const [key, t] of Object.entries(EMAIL_TOPICS) as Array<[EmailTopicKey, { name: string }]>) {
    const id = byName.get(t.name);
    if (id) out.set(key, id);
  }
  return out;
}

interface AudienceRow {
  email: string;
  first_name: string | null;
  band: string;
}

/** The audience, paged (PostgREST caps an RPC result at 1000 rows), all at one as-of time. */
async function audienceRows(db: Db, audience: BroadcastAudience, asOf: string): Promise<AudienceRow[]> {
  const out: AudienceRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .rpc('broadcast_audience', { p_audience: audience, p_as_of: asOf })
      .order('email', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`broadcast_audience(${audience}): ${error.message}`);
    const rows = (data ?? []) as AudienceRow[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function stageLog(db: Db, segment: string): Promise<StageLogRow[]> {
  const out: StageLogRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('broadcast_stage_members')
      .select('email, status')
      .eq('segment_name', segment)
      .order('email', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`broadcast_stage_members: ${error.message}`);
    const rows = (data ?? []) as StageLogRow[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function logStage(db: Db, segment: string, email: string, status: StageStatus, http: number, error?: string) {
  const { error: e } = await db.from('broadcast_stage_members').upsert(
    { segment_name: segment, email, status, http_status: http, error: error ?? null, staged_at: new Date().toISOString() },
    { onConflict: 'segment_name,email' },
  );
  if (e) console.error('broadcast_stage_members upsert failed', email, e.message);
}

async function forget(db: Db, segment: string, email: string) {
  const { error } = await db.from('broadcast_stage_members').delete().eq('segment_name', segment).eq('email', email);
  if (error) console.error('broadcast_stage_members delete failed', email, error.message);
}

/** Add one contact to a segment; a contact Resend does not have yet is created into it. */
async function addOne(email: string, firstName: string | null, segmentId: string): Promise<{ status: StageStatus; http: number; error?: string }> {
  let r = await addContactToSegment(email, segmentId);
  if (r.status === 429) {
    await sleep(2000);
    r = await addContactToSegment(email, segmentId);
  }
  if (r.ok) return { status: 'added', http: r.status };
  if (r.status !== 404) return { status: 'failed', http: r.status, error: r.error };

  const segments = [{ id: segmentId }];
  if (RESEND_MASTER_AUDIENCE_ID && RESEND_MASTER_AUDIENCE_ID !== segmentId) segments.push({ id: RESEND_MASTER_AUDIENCE_ID });
  const payload: Record<string, unknown> = { email, unsubscribed: false, segments };
  if (firstName && firstName.trim()) payload.first_name = firstName.trim();
  const c = await resend('/contacts', { method: 'POST', body: JSON.stringify(payload) });
  if (c.status >= 200 && c.status < 300) return { status: 'created', http: c.status };
  if (c.status === 409) {
    const again = await addContactToSegment(email, segmentId);
    if (again.ok) return { status: 'added', http: again.status };
    return { status: 'failed', http: again.status, error: again.error };
  }
  // 422 on a malformed address: Resend can never mail it, so it is settled as absent.
  if (c.status === 422) return { status: 'absent', http: c.status, error: JSON.stringify(c.body).slice(0, 200) };
  return { status: 'failed', http: c.status, error: JSON.stringify(c.body).slice(0, 200) };
}

async function segmentIdByName(name: string): Promise<string | null> {
  const { ids, failed } = await ensureSegmentsRetry([name]);
  if (failed.length) throw new Error(`segment ${name}: ${JSON.stringify(failed)}`);
  return ids.get(name) ?? null;
}

/** name for an id, among this team's segments (read-only lookup). */
async function segmentNameById(id: string): Promise<string | null> {
  const { ids } = await ensureSegmentsRetry([]);
  for (const [name, sid] of ids) if (sid === id) return name;
  return null;
}

async function findDraftByName(name: string): Promise<{ id: string; status: string } | null> {
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const r = await resend(`/broadcasts?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (r.status !== 200) throw new Error(`GET /broadcasts ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    const rows = (r.body?.data ?? []) as Array<{ id: string; name?: string; status?: string }>;
    const hit = rows.find((b) => b.name === name);
    if (hit) return { id: hit.id, status: String(hit.status ?? '') };
    if (!r.body?.has_more || rows.length === 0) break;
    after = rows[rows.length - 1].id;
  }
  return null;
}

interface ContentInput {
  name: string;
  subject: string;
  html: string;
}

function readContent(body: Record<string, unknown>): ContentInput | { error: string } {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  if (!name || name.length > 120) return { error: 'name required (max 120 chars)' };
  if (!subject || subject.length > 300) return { error: 'subject required (max 300 chars)' };
  const problem = checkBroadcastHtml(body.html);
  if (problem) return { error: problem };
  const content = typeof body.content === 'string' && body.content.trim() ? body.content.trim() : 'broadcast';
  // utm_campaign is required (hard gate 2026-10-28): the issue's own name, else the broadcast name.
  const campaign = typeof body.campaign === 'string' && body.campaign.trim() ? body.campaign.trim() : name;
  const html = tagEmailHtml(String(body.html), { medium: 'newsletter', content, campaign });
  return { name, subject, html };
}

interface StageResult {
  audience: BroadcastAudience;
  segment: string;
  segment_id: string;
  as_of: string;
  audience_size: number;
  added: number;
  created: number;
  absent: number;
  failed: number;
  removed: number;
  forgotten: number;
  remaining: number;
  in_segment: number;
  failures: Array<{ email: string; http: number; error?: string }>;
}

/** Converge one "Broadcast: ..." segment to the audience, within `batch` writes and `budgetMs`. */
async function stageSegment(
  db: Db,
  audience: BroadcastAudience,
  segment: string,
  batch: number,
  asOf: string,
  budgetMs: number,
): Promise<StageResult> {
  const rows = await audienceRows(db, audience, asOf);
  const names = new Map(rows.map((r) => [r.email, r.first_name]));
  const plan = planStage(rows.map((r) => r.email), await stageLog(db, segment));
  const segmentId = await segmentIdByName(segment);
  if (!segmentId) throw new Error(`could not create segment ${segment}`);

  const started = Date.now();
  const out = { added: 0, created: 0, absent: 0, failed: 0, removed: 0, forgotten: 0 };
  const failures: Array<{ email: string; http: number; error?: string }> = [];
  let budget = batch;

  for (const email of plan.toForget) {
    await forget(db, segment, email);
    out.forgotten++;
  }
  for (const email of plan.toRemove) {
    if (budget <= 0 || Date.now() - started > budgetMs) break;
    budget--;
    const r = await removeContactFromSegment(email, segmentId);
    if (r.ok) {
      await forget(db, segment, email);
      out.removed++;
    } else {
      out.failed++;
      if (failures.length < 20) failures.push({ email, http: r.status, error: r.error });
    }
    await sleep(WRITE_SPACING_MS);
  }
  for (const email of plan.toAdd) {
    if (budget <= 0 || Date.now() - started > budgetMs) break;
    budget--;
    const r = await addOne(email, names.get(email) ?? null, segmentId);
    await logStage(db, segment, email, r.status, r.http, r.error);
    out[r.status]++;
    if (r.status === 'failed' && failures.length < 20) failures.push({ email, http: r.http, error: r.error });
    await sleep(WRITE_SPACING_MS);
  }

  const after = planStage(rows.map((r) => r.email), await stageLog(db, segment));
  const remaining = after.toAdd.length + after.toRemove.length;

  // Remember which audience this segment holds, so the hourly refresh can re-stage it.
  const mark: Record<string, unknown> = { segment_name: segment, audience, updated_at: new Date().toISOString() };
  if (remaining === 0) mark.last_refreshed_at = new Date().toISOString();
  const { error: markErr } = await db.from('broadcast_segments').upsert(mark, { onConflict: 'segment_name' });
  if (markErr) console.error('broadcast_segments upsert failed', segment, markErr.message);

  return {
    audience, segment, segment_id: segmentId, as_of: asOf,
    audience_size: rows.length, ...out,
    remaining,
    in_segment: after.settled,
    failures,
  };
}

interface ScheduledBroadcast {
  id: string;
  name?: string | null;
  status?: string | null;
  scheduled_at?: string | null;
  sent_at?: string | null;
  created_at?: string | null;
  segment_id?: string | null;
  audience_id?: string | null;
}

/** Every Broadcast on the team (paginated list), or only the SCHEDULED ones. Scheduled ones are
 *  read in full: the list may omit scheduled_at / segment_id; the single read always has them. */
async function listBroadcasts(onlyScheduled: boolean, problems?: string[]): Promise<ScheduledBroadcast[]> {
  const out: ScheduledBroadcast[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const r = await resendRead(`/broadcasts?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`);
    if (r.status !== 200) throw new Error(`GET /broadcasts ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    const rows = (r.body?.data ?? []) as ScheduledBroadcast[];
    for (const b of rows) {
      if (b.status !== 'scheduled') {
        if (!onlyScheduled) out.push(b);
        continue;
      }
      await sleep(READ_SPACING_MS); // B3: stay under Resend's 10 requests per second
      const d = await resendRead(`/broadcasts/${encodeURIComponent(b.id)}`);
      if (d.status === 200 && d.body) out.push(d.body as unknown as ScheduledBroadcast);
      else {
        console.error('GET /broadcasts/{id} failed', b.id, d.status);
        // 2026-11-16 (B2): a scheduled Broadcast that cannot be read used to vanish from the
        // refresh without a word; the caller now hears about it.
        problems?.push(`scheduled Broadcast "${b.name ?? b.id}" could not be read from Resend (HTTP ${d.status}), so its list was not checked this hour`);
        if (!onlyScheduled) out.push(b);
      }
    }
    if (!r.body?.has_more || rows.length === 0) break;
    after = rows[rows.length - 1].id;
  }
  return out;
}

/** Every SCHEDULED Broadcast on the team, each read in full. */
async function scheduledBroadcasts(problems?: string[]): Promise<ScheduledBroadcast[]> {
  return listBroadcasts(true, problems);
}

/** Every email in `table` matching `filter`, paged (PostgREST caps a read at 1000 rows). */
async function emailsWhere(
  db: Db,
  table: string,
  // deno-lint-ignore no-explicit-any
  filter: (q: any) => any,
): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await filter(db.from(table).select('email'))
      .order('email', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as Array<{ email: string | null }>;
    for (const r of rows) if (r.email) out.push(r.email);
    if (rows.length < PAGE) break;
  }
  return out;
}

interface OptOutPushResult {
  due: number;
  pushed: number;
  absent: number;
  failed: number;
  remaining: number;
  /** Addresses whose push failed this run AND on an earlier run: a real, lasting problem. */
  repeat_failures: string[];
}

/**
 * B1 (2026-11-16): tell Resend about every opt-out it has not heard of yet, so the next
 * Broadcast skips that family whatever its segment holds. Same rule and log table as
 * contact-properties-sync's nightly pass (which keeps running): PATCH /contacts/{email}
 * unsubscribed:true, logged ok / absent / failed in resend_unsubscribe_sync. Never sets the
 * flag back to false. The echo this PATCH causes (contact.updated -> resend-webhook) is
 * ignored there for a homeschool-list opt-out, whose row exists before the push; a global
 * opt-out is already global. Throws only when the opt-out lists cannot be read.
 */
async function pushNewOptOuts(db: Db, budgetMs: number): Promise<OptOutPushResult> {
  const started = Date.now();
  const [globalEmails, listEmails, settledEmails, failedEmails] = await Promise.all([
    emailsWhere(db, 'waitlist_signups', (q) => q.not('unsubscribed_at', 'is', null)),
    emailsWhere(db, 'email_list_unsubscribes', (q) => q.eq('list', 'homeschool')),
    emailsWhere(db, 'resend_unsubscribe_sync', (q) => q.in('status', ['ok', 'absent'])),
    emailsWhere(db, 'resend_unsubscribe_sync', (q) => q.eq('status', 'failed')),
  ]);
  const due = optOutsToPush(globalEmails, listEmails, settledEmails);
  const failedBefore = new Set(failedEmails.map((e) => e.trim().toLowerCase()));
  const out: OptOutPushResult = { due: due.length, pushed: 0, absent: 0, failed: 0, remaining: due.length, repeat_failures: [] };

  let processed = 0;
  for (const email of due.slice(0, OPTOUT_PUSH_PER_RUN)) {
    if (Date.now() - started > budgetMs) break;
    processed++;
    let status = 0;
    let error: string | undefined;
    try {
      const res = await fetch(`${API}/contacts/${encodeURIComponent(email)}`, {
        method: 'PATCH',
        headers: resendHeaders(),
        body: JSON.stringify({ unsubscribed: true }),
        signal: AbortSignal.timeout(8_000),
      });
      status = res.status;
      if (!res.ok) error = (await res.text().catch(() => '')).slice(0, 200);
      else await res.body?.cancel();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const outcome = optOutPushOutcome(status);
    if (outcome === 'ok') out.pushed++;
    else if (outcome === 'absent') out.absent++;
    else {
      out.failed++;
      if (failedBefore.has(email)) out.repeat_failures.push(email);
    }
    const { error: upErr } = await db.from('resend_unsubscribe_sync').upsert(
      { email, status: outcome, http_status: status, error: outcome === 'failed' ? (error ?? null) : null, synced_at: new Date().toISOString() },
      { onConflict: 'email' },
    );
    if (upErr) console.error('resend_unsubscribe_sync upsert failed', email, upErr.message);
    if (status === 429) await sleep(2000);
    await sleep(WRITE_SPACING_MS);
  }
  out.remaining = Math.max(0, due.length - processed + out.failed);
  return out;
}

/**
 * B2 (2026-11-16): the founder alert for a broken refresh, sent at most once per 6-hour block
 * through a Resend Idempotency-Key (a repeat with the same key is not sent again; a 409 means
 * this block's alert already went). Not _shared/founder-alert.ts: adding a key there would
 * make every function that imports it stale. Same sender, recipient and env names. Never throws.
 */
async function alertFounderOnce(subject: string, text: string, key: string): Promise<'sent' | 'already' | 'failed'> {
  const sendKey = Deno.env.get('RESEND_API_KEY') ?? RESEND_KEY;
  const to = Deno.env.get('FOUNDER_EMAIL') ?? 'hello@edeninstitute.health';
  const from = Deno.env.get('FROM_EMAIL') ?? 'The Eden Institute <hello@edeninstitute.health>';
  if (!sendKey) {
    console.error('broadcast-stage: no Resend key; could not send the refresh alert');
    return 'failed';
  }
  try {
    const res = await fetch(`${API}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
    });
    if (res.ok) {
      await res.body?.cancel();
      return 'sent';
    }
    if (res.status === 409) {
      await res.body?.cancel();
      return 'already';
    }
    console.error('broadcast-stage: refresh alert refused', res.status, (await res.text().catch(() => '')).slice(0, 200));
    return 'failed';
  } catch (e) {
    console.error('broadcast-stage: refresh alert failed', e instanceof Error ? e.message : String(e));
    return 'failed';
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!isServiceRoleRequest(req)) return serviceRoleRequired(corsHeaders);
  if (!RESEND_KEY) return json({ error: 'RESEND_CONTACTS_KEY / RESEND_API_KEY missing' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid JSON body' }, 400);
  }
  const mode = body.mode;
  const db = admin();
  const asOf = new Date().toISOString();

  try {
    if (mode === 'preview') {
      const names = isBroadcastAudience(body.audience) ? [body.audience] : [...BROADCAST_AUDIENCES];
      const counts: Record<string, number> = {};
      for (const n of names) counts[n] = (await audienceRows(db, n, asOf)).length;
      let plan = null;
      if (isBroadcastAudience(body.audience) && isBroadcastSegmentName(body.segment)) {
        const p = planStage((await audienceRows(db, body.audience, asOf)).map((r) => r.email), await stageLog(db, body.segment));
        plan = { to_add: p.toAdd.length, to_remove: p.toRemove.length, to_forget: p.toForget.length, settled: p.settled };
      }
      return json({ mode, as_of: asOf, counts, plan });
    }

    if (mode === 'stage') {
      if (!isBroadcastAudience(body.audience)) return json({ error: `audience must be one of ${BROADCAST_AUDIENCES.join(', ')}` }, 400);
      if (!isBroadcastSegmentName(body.segment)) return json({ error: `segment must be named "${BROADCAST_SEGMENT_PREFIX}..."` }, 400);
      const batch = Math.max(1, Math.min(MAX_BATCH, Number(body.batch) || DEFAULT_BATCH));
      const result = { mode, ...(await stageSegment(db, body.audience, body.segment, batch, asOf, TIME_BUDGET_MS)) };
      console.log('broadcast-stage stage', JSON.stringify({ ...result, failures: result.failures.length }));
      return json(result, result.failed ? 207 : 200);
    }

    if (mode === 'inspect') {
      // Read-only (punch #22 go-live, 2026-11-05): one Broadcast's fingerprint, so a re-tag can be
      // proven to leave the approved email byte for byte unchanged (compare before and after).
      const id = typeof body.broadcast_id === 'string' ? body.broadcast_id.trim() : '';
      if (!id) return json({ error: 'broadcast_id required' }, 400);
      const b = await resend(`/broadcasts/${encodeURIComponent(id)}`);
      if (b.status !== 200 || !b.body) return json({ error: `GET /broadcasts/${id} ${b.status}` }, 502);
      const html = String(b.body.html ?? '');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
      return json({
        mode, id, name: b.body.name ?? null, status: b.body.status ?? null, scheduled_at: b.body.scheduled_at ?? null,
        topic_id: b.body.topic_id ?? null, segment_id: b.body.segment_id ?? b.body.audience_id ?? null,
        subject: b.body.subject ?? null, from: b.body.from ?? null, reply_to: b.body.reply_to ?? null,
        html_length: html.length,
        html_sha256: Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, '0')).join(''),
      });
    }

    if (mode === 'topics') {
      // Punch #22 go-live (2026-11-05). Reports each EMAIL_TOPICS topic in Resend; with
      // { create: true } it creates any that are missing, opt_in (everyone keeps receiving it
      // unless she unticks it; Resend cannot change this after creation) and public (shown on
      // the preference page; Resend's default is private, which would hide the choice). An
      // existing topic is reported, never changed. Done here because this function holds the
      // full-access Resend key and the Resend connector cannot set visibility.
      const listed = await resend('/topics?limit=100');
      if (listed.status !== 200 || !Array.isArray(listed.body?.data)) {
        return json({ error: `GET /topics ${listed.status}`, body: listed.body }, 502);
      }
      const existing = listed.body.data as Array<Record<string, unknown>>;
      const report: Array<Record<string, unknown>> = [];
      for (const [key, t] of Object.entries(EMAIL_TOPICS) as Array<[EmailTopicKey, { name: string; description: string }]>) {
        const found = existing.find((e) => String(e.name ?? '') === t.name);
        if (found) {
          report.push({
            key, name: t.name, id: found.id ?? null, action: 'exists',
            default_subscription: found.default_subscription ?? null, visibility: found.visibility ?? null,
          });
          continue;
        }
        if (body.create !== true) {
          report.push({ key, name: t.name, id: null, action: 'missing' });
          continue;
        }
        const made = await resend('/topics', {
          method: 'POST',
          body: JSON.stringify({ name: t.name, description: t.description, default_subscription: 'opt_in', visibility: 'public' }),
        });
        if (made.status < 200 || made.status >= 300) {
          return json({ error: `could not create topic "${t.name}"`, status: made.status, body: made.body, report }, 502);
        }
        report.push({ key, name: t.name, id: made.body?.id ?? null, action: 'created' });
      }
      return json({ mode, topics: report });
    }

    if (mode === 'status') {
      const all = await listBroadcasts(false);
      return json({
        mode,
        checked_at: new Date().toISOString(),
        broadcasts: all.map((b) => ({
          id: b.id,
          name: b.name ?? null,
          status: b.status ?? null,
          scheduled_at: b.scheduled_at ?? null,
          sent_at: b.sent_at ?? null,
          created_at: b.created_at ?? null,
        })),
      });
    }

    if (mode === 'refresh_due') {
      const nowMs = Date.now();
      const runStarted = Date.now();
      // B2: every reason this run could not do its job. Any entry -> 500, and the ones that
      // matter now also go to `alerts` (see refreshProblemAlerts) for the founder email.
      const problems: string[] = [];
      const alerts: string[] = [];

      // B1: opt-outs reach Resend first, so even a list refreshed hours ago skips them.
      let optouts: OptOutPushResult | null = null;
      try {
        optouts = await pushNewOptOuts(db, OPTOUT_PUSH_BUDGET_MS);
        if (optouts.failed > 0) {
          problems.push(`${optouts.failed} unsubscribe(s) could not be passed to Resend this hour`);
        }
        if (optouts.repeat_failures.length) {
          alerts.push(
            `${optouts.repeat_failures.length} unsubscribe(s) keep failing to reach Resend, so a Friday email could still reach them: ${optouts.repeat_failures.slice(0, 5).join(', ')}`,
          );
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        problems.push(`could not read the unsubscribe lists (${msg}), so new unsubscribes were not passed to Resend`);
        alerts.push(`could not read the unsubscribe lists (${msg}), so new unsubscribes were not passed to Resend`);
      }

      let scheduled: ScheduledBroadcast[] = [];
      try {
        // A scheduled Broadcast that cannot be read has no known send time, so it alerts at once.
        const unreadable: string[] = [];
        scheduled = await scheduledBroadcasts(unreadable);
        problems.push(...unreadable);
        alerts.push(...unreadable);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        problems.push(`could not list the Broadcasts in Resend (${msg}), so no list was refreshed this hour`);
        alerts.push(`could not list the Broadcasts in Resend (${msg}), so no list was refreshed this hour`);
      }
      const due = dueForRefresh(scheduled, nowMs);
      // Every scheduled Broadcast with its parsed send time, so "nothing due" can be told
      // apart from "could not read the send time" (a NaN time is never due).
      const upcoming = scheduled.map((b) => {
        const at = parseResendTime(b.scheduled_at);
        return {
          broadcast: b.name ?? b.id,
          scheduled_at: b.scheduled_at ?? null,
          sends_in_hours: Number.isFinite(at) ? Math.round((at - nowMs) / 360_000) / 10 : null,
          due: due.includes(b),
        };
      });
      const report: Array<Record<string, unknown>> = [];
      if (due.length) {
        await sleep(READ_SPACING_MS); // B3: the Broadcast reads just above count toward Resend's 10/s
        const { ids, failed: segListFailed } = await ensureSegmentsRetry([]);
        const nameById = new Map([...ids].map(([name, id]) => [id, name]));
        for (const b of due) {
          const label = String(b.name ?? b.id);
          const sendAtMs = parseResendTime(b.scheduled_at);
          // A problem with this Broadcast reaches the founder once it is inside 8 hours of its send.
          const problem = (text: string, alertNow = refreshProblemAlerts(sendAtMs, nowMs)) => {
            problems.push(`"${label}": ${text}`);
            if (alertNow) alerts.push(`"${label}" (sends ${b.scheduled_at}): ${text}`);
          };
          const segName = nameById.get(String(b.segment_id ?? b.audience_id ?? '')) ?? null;
          const item: Record<string, unknown> = { broadcast: label, scheduled_at: b.scheduled_at, segment: segName };
          report.push(item);
          // B2: an unreadable segment list used to look like "not a Broadcast segment" and pass as 200.
          if (segListFailed.length) {
            item.error = `could not read the segment list from Resend: ${JSON.stringify(segListFailed).slice(0, 200)}`;
            problem('its list could not be refreshed (Resend would not list the segments)');
            continue;
          }
          if (!isBroadcastSegmentName(segName)) {
            item.skipped = 'not a "Broadcast: " segment';
            continue;
          }
          const { data: seg, error: segErr } = await db.from('broadcast_segments')
            .select('audience, last_refreshed_at').eq('segment_name', segName).maybeSingle();
          if (segErr) {
            // B2: a database error used to read as "no audience recorded", logged only.
            item.error = `broadcast_segments: ${segErr.message}`;
            problem(`its list could not be refreshed (database error: ${segErr.message})`);
            continue;
          }
          if (!seg || !isBroadcastAudience(seg.audience)) {
            item.skipped = 'no audience recorded for this segment (stage it once by hand)';
            console.error('broadcast-stage refresh_due: no audience for', segName);
            // Not a blip: it will not heal on its own, so it alerts at once.
            problem('no audience is recorded for its list, so it never refreshes (stage it once by hand)', true);
            continue;
          }
          if (!needsRefresh(seg.last_refreshed_at, nowMs, REFRESH_EVERY_MS, sendAtMs)) {
            item.skipped = `refreshed at ${seg.last_refreshed_at}`;
            continue;
          }
          const left = REFRESH_TIME_BUDGET_MS - (Date.now() - runStarted);
          if (left <= 0) {
            item.skipped = 'out of time this run; next hour continues';
            continue;
          }
          try {
            const r = await stageSegment(db, seg.audience, segName, MAX_BATCH, new Date().toISOString(), left);
            Object.assign(item, {
              audience: r.audience, audience_size: r.audience_size, added: r.added + r.created,
              removed: r.removed, absent: r.absent, failed: r.failed, remaining: r.remaining, in_segment: r.in_segment,
            });
            if (r.failed > 0) problem(`${r.failed} add/remove call(s) to Resend failed while refreshing its list`);
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            item.error = msg;
            problem(`its list could not be refreshed (${msg})`);
          }
        }
      }

      let alert: string | null = null;
      if (alerts.length) {
        alert = await alertFounderOnce(
          'Eden alert: the Friday list refresh hit a problem',
          refreshAlertText(alerts),
          refreshAlertKey(nowMs),
        );
      }
      console.log('broadcast-stage refresh_due', JSON.stringify({ optouts, report, problems, alert }));
      if (problems.length) console.error('broadcast-stage refresh_due problems', JSON.stringify(problems));
      return json(
        { mode, checked_at: new Date(nowMs).toISOString(), due: due.length, upcoming, optouts, report, problems, alert },
        problems.length ? 500 : 200,
      );
    }

    if (mode === 'create') {
      if (!isBroadcastSegmentName(body.segment)) return json({ error: `segment must be named "${BROADCAST_SEGMENT_PREFIX}..."` }, 400);
      const c = readContent(body);
      if ('error' in c) return json({ error: c.error }, 400);
      const log = await stageLog(db, body.segment);
      if (!log.some((r) => r.status === 'added' || r.status === 'created')) {
        return json({ error: `segment ${body.segment} has not been staged; run stage first` }, 409);
      }
      const segmentId = await segmentIdByName(body.segment);
      if (!segmentId) return json({ error: `segment ${body.segment} not found` }, 502);
      // Optional topic (punch #22): the Broadcast skips anyone who unticked it.
      let topicId: string | undefined;
      if (body.topic !== undefined) {
        if (!isEmailTopicKey(body.topic)) return json({ error: `topic must be one of ${Object.keys(EMAIL_TOPICS).join(', ')}` }, 400);
        topicId = (await liveTopicIds()).get(body.topic);
        if (!topicId) return json({ error: `topic "${EMAIL_TOPICS[body.topic].name}" is not set up in Resend` }, 409);
      }
      const payload = {
        segment_id: segmentId, from: FROM, reply_to: REPLY_TO, subject: c.subject, html: c.html, name: c.name,
        ...(topicId ? { topic_id: topicId } : {}),
      };

      const existing = await findDraftByName(c.name);
      if (existing && existing.status !== 'draft') {
        return json({ error: `a ${existing.status} Broadcast named "${c.name}" already exists`, id: existing.id }, 409);
      }
      const r = existing
        ? await resend(`/broadcasts/${existing.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await resend('/broadcasts', { method: 'POST', body: JSON.stringify({ ...payload, send: false }) });
      if (r.status < 200 || r.status >= 300) return json({ error: 'Resend refused the Broadcast', status: r.status, body: r.body }, 502);
      return json({ mode, id: r.body?.id ?? existing?.id ?? null, action: existing ? 'updated' : 'created', name: c.name, segment: body.segment });
    }

    if (mode === 'proof') {
      const c = readContent(body);
      if ('error' in c) return json({ error: c.error }, 400);
      const { email: founder } = await resolveFounderEmail();
      const segmentId = await segmentIdByName(PROOF_SEGMENT);
      if (!segmentId) return json({ error: 'could not create the proof segment' }, 502);
      const add = await addOne(founder, null, segmentId);
      if (add.status === 'failed' || add.status === 'absent') return json({ error: 'could not add the founder to the proof segment', add }, 502);

      // The proof segment must hold the founder and nobody else, or nothing is sent.
      const members = await resend(`/contacts?segment_id=${encodeURIComponent(segmentId)}&limit=100`);
      const list = (members.body?.data ?? []) as Array<{ email?: string; unsubscribed?: boolean }>;
      const emails = list.map((m) => String(m.email ?? '').toLowerCase());
      if (members.status !== 200 || emails.length !== 1 || emails[0] !== founder) {
        return json({ error: 'proof segment is not exactly the founder; nothing sent', status: members.status, members: emails }, 409);
      }
      if (list[0].unsubscribed) {
        return json({ error: `${founder} is unsubscribed in Resend, so a Broadcast would skip it; nothing sent` }, 409);
      }
      const r = await resend('/broadcasts', {
        method: 'POST',
        body: JSON.stringify({
          segment_id: segmentId, from: FROM, reply_to: REPLY_TO, subject: c.subject, html: c.html,
          name: `PROOF ${c.name}`.slice(0, 120), send: true,
        }),
      });
      if (r.status < 200 || r.status >= 300) return json({ error: 'Resend refused the proof', status: r.status, body: r.body }, 502);
      return json({ mode, sent: true, id: r.body?.id ?? null, to: founder, subject: c.subject });
    }

    if (mode === 'schedule') {
      const id = typeof body.broadcast_id === 'string' ? body.broadcast_id.trim() : '';
      if (!id) return json({ error: 'broadcast_id required' }, 400);
      if (!isBroadcastAudience(body.audience)) return json({ error: 'audience required' }, 400);
      const when = checkScheduledAt(body.scheduled_at, Date.now());
      if ('error' in when) return json({ error: when.error }, 400);

      const b = await resend(`/broadcasts/${encodeURIComponent(id)}`);
      if (b.status !== 200 || !b.body) return json({ error: `GET /broadcasts/${id} ${b.status}` }, 502);
      const name = String(b.body.name ?? '');
      if (typeof body.confirm_name !== 'string' || body.confirm_name !== name) {
        return json({ error: 'confirm_name must be the Broadcast\'s exact name', name }, 400);
      }
      if (b.body.status !== 'draft') return json({ error: `Broadcast is ${b.body.status}, not a draft` }, 409);
      const segId = String(b.body.segment_id ?? b.body.audience_id ?? '');
      const segName = segId ? await segmentNameById(segId) : null;
      if (!isBroadcastSegmentName(segName)) return json({ error: 'Broadcast is not aimed at a "Broadcast: " segment', segment: segName }, 409);
      // Once families can choose topics, a Broadcast without one would ignore their choices.
      if (!b.body.topic_id && (await liveTopicIds()).size > 0) {
        return json({ error: 'topics are live, so this Broadcast needs a topic; re-create it with topic set' }, 409);
      }
      const plan = planStage((await audienceRows(db, body.audience, asOf)).map((r) => r.email), await stageLog(db, segName));
      if (plan.toAdd.length || plan.toRemove.length) {
        return json({ error: 'segment does not match the audience right now; run stage first', to_add: plan.toAdd.length, to_remove: plan.toRemove.length }, 409);
      }
      const s = await resend(`/broadcasts/${encodeURIComponent(id)}/send`, { method: 'POST', body: JSON.stringify({ scheduled_at: when.iso }) });
      if (s.status < 200 || s.status >= 300) return json({ error: 'Resend refused the schedule', status: s.status, body: s.body }, 502);
      console.log('broadcast-stage scheduled', id, name, segName, when.iso, plan.settled);
      return json({ mode, scheduled: true, id, name, segment: segName, scheduled_at: when.iso, recipients_settled: plan.settled });
    }

    return json({ error: 'mode must be preview, stage, create, proof, schedule or refresh_due' }, 400);
  } catch (e) {
    console.error('broadcast-stage error', e instanceof Error ? e.message : String(e));
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
