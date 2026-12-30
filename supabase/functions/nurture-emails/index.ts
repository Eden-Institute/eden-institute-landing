// nurture-emails — Lock #48 queue drainer + legacy Email 5 fallback
//
// Caller: Vercel cron at /api/cron/drain-nurture-queue (every 15 min, per vercel.json)
// Auth: Caller sends Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>. verify_jwt = true is pinned
// in supabase/config.toml, and the handler additionally rejects any non-service-role caller
// (isServiceRoleRequest, _shared/require-service-role.ts). The anon key is a valid JWT and
// passes the gateway alone, so the in-code role check is what limits this to the Vercel cron.
//
// Flows handled (Deno.serve sets the run order):
//
//   1. drainNurtureQueue() — Lock #48 consumer side. Pulls public.nurture_email_queue
//      rows where status='pending' AND scheduled_for <= now(). Quiz/constitution
//      drip (positions 2-7). Includes Phase 1 behavioral suppression (don't
//      re-pitch a purchased offer).
//
//   2. drainMagnetQueue() — homeschool (Sprouts/Seedlings) sequence from
//      public.magnet_email_queue. Positions:
//        2 — Week 2 curriculum (band-specific: Chamomile / Tulsi)
//        3 — Week 3 "come along for the ride" Facebook/story (band-agnostic)
//        4 — Week 4 older-kids stopgap → the Back to Eden book (band-agnostic)
//        5 — Week 5 use the Around-the-Table cards (band-agnostic)
//        6 — Week 6 seasonal herb (band-agnostic)
//        7 — Week 7 devotional (band-agnostic)
//      Queued per free-week sign-up (resend-waitlist): 1 (next-morning note, 8 AM
//      Central), 11-15 (daily Lessons 1-5, Days 2-6, _shared/free-week-lessons.ts,
//      since 2026-11-19), 2 (Day 7 check-in, A/B since 2026-11-16) and 8 (Day 10
//      Starter note). Position 2 no longer carries Week 2 (see the call site).
//      Position 3 and the 4-7 chain are DORMANT: nothing enqueues 3, so
//      MAGNET_CHAIN_NEXT never fires. Kept so the tail can be re-enabled by
//      enqueueing 3 again; see migration 20260728234500. Band-agnostic
//      positions (3-7) are de-duplicated so a family in BOTH bands gets each
//      of those once; Week 2 is NOT deduped (different real curriculum).
//
//   3. legacyEmail5() — Pre-Lock-#48 path for the constitution Email 5 fallback. RETIRED 2026-10-15
//      (LEGACY_EMAIL5_RETIRED): the quiz drip ends at Email 4.
//
//   4. drainFollowupQueue() — public.followup_email_queue (2026-10-15): the Back to Eden
//      Chapter 1 track (positions 2-4, days 2/4/6) and the refund note (position 1, 3 days
//      after a full refund). Copy: _shared/lead-track-templates.ts, approved by the founder
//      in her inbox 2026-10-15. Position 4 of BOTH lead tracks (this one and the quiz) sends
//      only to someone who tapped Yes on the day-2 children question
//      (public.children_at_home_answers); anyone else's row is cancelled.
//
// Engagement tagging: every send carries campaign + email_key tags; Resend
// echoes them on open/click webhooks (-> public.email_events) for the founder
// dashboard. Tag values are [A-Za-z0-9_-] per Resend's rules.
//
// Failed sends (2026-09-16, _shared/send-backoff.ts): a transient Resend error
// (429, daily quota, 5xx, network) leaves the row pending with next_attempt_at
// pushed out on an exponential backoff, for up to 24 hours from first_failed_at.
// Every drain query skips rows still waiting out a backoff (dueFilter), so they
// never take a batch slot from rows that are due. After 24 hours the row is
// marked failed with gave_up_at set, and alertFounderOfGiveUps() emails the
// founder one summary (founder_alerted_at: once per row, at most one email an
// hour). A permanent error (400 validation, invalid address) fails at once, as
// before. Nothing about WHEN a row counts as sent changed: status and markSent
// are exactly as they were, so a sent row is never picked up again.
//
// No double sends (2026-11-16, area 6 N1, _shared/drip-idempotency.ts): every
// drip send carries a Resend Idempotency-Key of table + row id + retry_count, so a
// row whose "mark sent" was lost, or that two runs picked up at once, is refused
// by Resend the second time (kept 24 h) instead of reaching the family twice.
//
// Fail closed on unreadable checks (2026-11-16, area 6 N2/N3): the Founding Family
// opt-out and test-order checks and the parents-email Yes check throw on a
// database error, so the row stays pending and is retried, never sent to someone
// who left and never cancelled for someone who said Yes.
//
// Behavioral suppression (Phase 1): drainNurtureQueue cancels a queued email
// that would re-pitch an offer the recipient already bought. Phase 2 (branch to
// a DIFFERENT next email) is deferred until the full K-12 curriculum exists.

import {
  buildNurtureEmail5,
  buildNurtureArc1,
  buildNurtureArc2,
  buildNurtureArc3,
  buildMagnetWeek3FacebookEmail,
  toSlug,
} from '../_shared/nurture-email-templates.ts';
import {
  buildMagnetWeek4Email,
  buildMagnetWeek5Email,
  buildMagnetWeek6Email,
  buildMagnetWeek7Email,
} from '../_shared/homeschool-followup-templates.ts';
import {
  buildLaunchEmail,
  variantForEmail,
  EMAIL_7_RESEND_POSITION,
} from '../_shared/launch-sequence-templates.ts';
import { foundersFormUrl } from '../_shared/founders-link.ts';
import {
  BAND_SPACING_MS,
  buildFreeWeekLessonForPosition,
  FREE_WEEK_BAND_SPACED_POSITIONS,
  type FreeWeekPs,
  buildFreeWeekOpenWeek1Email,
  buildFreeWeekPlanEmail,
  freeWeekOpenWeek1EmailKey,
  buildFreeWeekStartWeekEmail,
  FREE_WEEK_START_WEEK_POSITION,
  FRESHSTART_2027,
  freeWeekNextMorningPs,
  freeWeekStartWeekEmailKey,
  freshStart2027WindowOpen,
  freeWeekPsHtml,
  isFreeWeekLessonPosition,
  MAGNET_DRAIN_ORDER,
} from '../_shared/free-week-lessons.ts';
import { FREE_WEEK_ORDER_POSITIONS, isFreeWeekOrderStep, planFreeWeekStep } from '../_shared/free-week-order.ts';
import { buildBuyerEmail } from '../_shared/buyer-sequence-templates.ts';
import { buildFoundingFamilyEmail, type FoundingFamilyStep } from '../_shared/founding-family-templates.ts';
import { claimSendDay, nextCentralMorning, releaseSendDay } from '../_shared/send-day-guard.ts';
import {
  buildChapterEmail2,
  buildChapterEmail3,
  buildParentsEmail,
  buildQuizEmail2,
  buildQuizEmail3,
  buildRefundNote,
} from '../_shared/lead-track-templates.ts';
import { childrenAnswerUrls } from '../_shared/children-answer.ts';
import {
  type Band,
  type BookEdition,
  buildBookTenets,
  buildBookThanks,
  buildBookWords,
  buildGuideBook,
  buildGuideHowTo,
  buildGuideParents,
  buildPrintReviewAsk,
  buildSecondBandStarterCheckIn,
  buildSecondBandStarterThanks,
  buildStarterWeek8Email,
  buildStarterWeeks10Email,
  buildTwoBandPrintThanks,
  buildTwoBandRhythm,
  buildTwoBandWords,
} from '../_shared/purchase-track-templates.ts';
import { getGuideByNickname, getGuideBySlug } from '../_shared/guide/registry.ts';
import { PRINT_CANCELLED_TEMPLATE } from '../_shared/order-messages.ts';
import { applyUnsub, type EmailList } from '../_shared/email-unsubscribe.ts';
import { tagEmailHtml } from '../_shared/email-utm.ts';
import { isServiceRoleRequest, serviceRoleRequired } from '../_shared/require-service-role.ts';
import { pgrstFetch } from '../_shared/pgrst-retry.ts';
import { captureException } from '../_shared/sentry.ts';
import { escapeLikePattern } from '../_shared/like-escape.ts';
import { dueFilter, planSendFailure, type SendFailure } from '../_shared/send-backoff.ts';
import { dripIdempotencyKey, readIdempotencyConflict } from '../_shared/drip-idempotency.ts';
import { alertFounder } from '../_shared/founder-alert.ts';
import { DRAIN_TABLES, readFailureAlert, readFailures } from '../_shared/drain-read-failure.ts';
import { rowsOrThrow } from '../_shared/signup-safety.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
};

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const QUEUE_BATCH = 50;
const RATE_LIMIT_MS = 300;

// All five drains share one invocation, and the edge worker is killed at about
// 150 s (contact-properties-sync hit WORKER_RESOURCE_LIMIT there on 2026-09-03).
// Past this budget no new row is picked up, so the run ends before the worker is
// killed mid-row (between a Resend send and markSent, which would re-send it next
// tick). Untouched rows stay pending for the next tick.
const RUN_BUDGET_MS = 110_000;
let runDeadline = 0;
function budgetExhausted(): boolean {
  return Date.now() > runDeadline;
}

type ResendTag = { name: string; value: string };

// sequence_position → engagement email_key for the quiz/constitution drip.
// Positions 2-4 are the constitution emails; 5-7 are the post-drip 3-arc.
const CONSTITUTION_KEY_BY_POS: Record<number, string> = {
  2: 'constitution_2',
  3: 'constitution_3',
  4: 'constitution_4',
  5: 'arc_1',
  6: 'arc_2',
  7: 'arc_3',
};

// Homeschool magnet positions 3-7 → engagement email_key (position 2 is keyed
// per-band as magnet_w2_<band> at the call site).
const MAGNET_KEY_BY_POS: Record<number, string> = {
  3: 'magnet_w3_fb',
  4: 'magnet_w4_course',
  5: 'magnet_w5_cards',
  6: 'magnet_w6_herb',
  7: 'magnet_w7_devotional',
};

// Band-agnostic positions: identical copy regardless of band, so a both-band
// family should receive each ONCE. Week 2 is band-specific and excluded.
const MAGNET_BAND_AGNOSTIC = new Set<number>([3, 4, 5, 6, 7]);

// Band-specific welcome steps a both-band family gets once per band: the next-morning
// note (1), the Day 7 check-in (2), the Day 10 Starter note (8), since 2026-11-19
// the daily Lessons 1-5 (11-15) and, since 2026-12-16, the Day 30 "start week" note (16). The set and BAND_SPACING_MS live in
// _shared/free-week-lessons.ts so the lesson tests cover them. About 1 family in 5
// takes both free weeks, most within minutes, so each pair used to land in the same
// minute. Founder decision 2026-10-14: the second band's copy of a step goes 2 days after
// the first band's. Enforced here at send time, so it also covers rows queued earlier.
// Since 2026-11-24 (#473, "One band, then the other") the free-week order check runs first
// and holds a family's second band until the first band's free week is done
// (_shared/free-week-order.ts), so this 2-day spacing is now only a backstop.
const BAND_SPACED_POSITIONS = FREE_WEEK_BAND_SPACED_POSITIONS;

// Chained scheduling: when position N sends, enqueue N+1 at +7 days. Only
// position 2 is enqueued (resend-waitlist, since 2026-07-28). Position 3 and
// the 4-7 chain are DORMANT: nothing enqueues 3, so this map never fires. Kept
// so the tail can be re-enabled by enqueueing 3 again; see migration
// 20260728234500.
const MAGNET_CHAIN_NEXT: Record<number, number> = { 3: 4, 4: 5, 5: 6, 6: 7 };
const MAGNET_CHAIN_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

// Positions whose builder actually reads `founding` (launch-sequence-templates.ts).
// 8-12 and 19-21 ignore it, so the volatile founding_gate RPC is only worth
// calling for these.
const FOUNDING_AWARE_POSITIONS = new Set<number>([13, 14, 15, 16, 17]);

// July 2026 Sprouts preorder launch sequence (launch_email_queue). All 7 rows
// are enqueued up front (backfill script for the fixed-date cohort; the
// enqueue_launch_sequence_on_signup DB trigger for post-July-9 signups), so
// there is no chaining. Larger batch than the evergreen queues: launch day
// puts ~1,500 rows due at the same instant, and at 50/run the tail would send
// ~7 hours late. 200 rows x 300 ms ≈ 60 s of sleep alone, before the per-row
// lookups and the Resend call, so a full batch may not finish in one run: the
// whole invocation is time-boxed by RUN_BUDGET_MS and the tail sends next tick.
const LAUNCH_QUEUE_BATCH = 200;

function engagementTags(campaign: string, emailKey: string): ResendTag[] {
  return [
    { name: 'campaign', value: campaign },
    { name: 'email_key', value: emailKey },
  ];
}

// ── Phase 1 behavioral suppression (quiz/constitution drip) ──
// Returns true if the queued email at this sequence_position would re-pitch an
// offer the recipient already bought, and should therefore be cancelled rather
// than sent. Mapping reflects the CURRENT sequence:
//   pos 2/3/4 → primary CTA was the Foundations course; since the course was
//               retired 2026-10-14 it is the Back to Eden book. purchased_course
//               still suppresses (no one new can buy it). Book purchases are not
//               tracked on quiz_completions, so nothing gates the book pitch, the
//               same as pos 6 always was.
//   pos 5 (arc-1) → the $4.99 guide alone since 2026-10-14 (it pitched the guide
//               AND the course before, so it needed both owned to suppress). Now
//               owning the guide is enough.
//   pos 6/7 (app+book, homeschool+FB) → no guide/course purchase to gate on
// REVISIT this mapping when the offer-ladder revamp re-sequences pitches.
function shouldSuppress(
  position: number,
  purchasedCourse: boolean,
  purchasedGuide: boolean,
): boolean {
  if ((position === 2 || position === 3 || position === 4) && purchasedCourse) return true;
  if (position === 5 && purchasedGuide) return true;
  return false;
}

async function supabaseQuery(
  path: string,
  options: RequestInit = {},
): Promise<any> {
  const res = await pgrstFetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY!,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer:
        options.method === 'PATCH' ? 'return=minimal' : 'return=representation',
      ...options.headers,
    },
  });
  if (options.method === 'PATCH') return { ok: res.ok, status: res.status };
  return res.json();
}

// Runs AFTER Resend accepted the email. If the row is not marked, the next run
// sends the same email again: a gateway 504 on this PATCH did exactly that on
// 2026-09-11 (constitution_5 five times to one subscriber) and 2026-09-13.
// pgrstFetch already retried it; if it still failed, say so loudly instead of
// carrying on as if it had worked. Never throws, so a failed mark cannot fall
// into a caller's catch and be counted as a failed send.
async function markSent(
  table: string,
  id: string,
  fields: Record<string, unknown>,
): Promise<void> {
  let status: number | string;
  try {
    const res = await supabaseQuery(`${table}?id=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
    });
    if (res.ok) return;
    status = res.status;
  } catch (err) {
    status = err instanceof Error ? err.name : 'error';
  }
  // Since 2026-11-16 (N1) the next run resends with the SAME Idempotency-Key (retry_count
  // is unchanged), so Resend refuses the repeat for 24 hours and the row is marked then.
  const message = `sent but could not mark ${table} ${id} (${status}); the next run's repeat carries the same Idempotency-Key, so Resend should refuse it`;
  console.error(`nurture-emails: ${message}`);
  await captureException(new Error(message), { function: 'nurture-emails', table, id, status });
}

// Enqueue the next magnet position for this recipient at +7 days. Idempotent via
// the (recipient_email, band, sequence_position) conflict target + merge.
async function enqueueNextMagnet(row: any, nextPos: number): Promise<void> {
  const scheduledFor = new Date(Date.now() + MAGNET_CHAIN_DELAY_MS).toISOString();
  const res = await pgrstFetch(
    `${SUPABASE_URL}/rest/v1/magnet_email_queue?on_conflict=recipient_email,band,sequence_position`,
    {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal,resolution=merge-duplicates',
      },
      body: JSON.stringify([
        {
          recipient_email: row.recipient_email,
          first_name: row.first_name || 'friend',
          band: row.band,
          sequence_position: nextPos,
          scheduled_for: scheduledFor,
          status: 'pending',
        },
      ]),
    },
  );
  if (!res.ok) {
    const t = await res.text().catch(() => '<unreadable>');
    console.error('enqueueNextMagnet failed', { status: res.status, body: t, nextPos, email: row.recipient_email });
  }
}

interface SendResult {
  ok: boolean;
  error?: string;
  status?: number;
  name?: string;
  /** Resend refused a repeat of a key it already took (409 invalid_idempotent_request): mark sent. */
  duplicate?: boolean;
  /** Another run is sending this row right now (409 concurrent_idempotent_requests): leave it alone. */
  inFlight?: boolean;
  /** One Eden nurture email a day (2026-11-20): this address already had one today, so the row was moved
   *  to 8 AM Central tomorrow, still pending. Not a failure. */
  deferred?: boolean;
}

// idempotencyKey: dripIdempotencyKey(table, row.id, row.retry_count) for every drip (N1).
//
// queueRow (2026-11-20, spec section 11 / answer 5, "never two Eden nurture emails on one day"): every
// queue drip passes its table + row id. Right before Resend, sendEmail claims the address's Central day in
// public.nurture_send_log (_shared/send-day-guard.ts). If another email (any nurture queue, or the Wired
// learner drip) already has today, the row is moved to 8 AM Central tomorrow, left pending, and nothing
// is sent ({ deferred: true }). A send that fails gives the day back. The guard fails OPEN: if the log
// cannot be read, the email sends. Friday Broadcasts are not in the log and never hold anything.
async function sendEmail(
  to: string,
  subject: string,
  html: string,
  list: EmailList,
  tags: ResendTag[] | undefined,
  idempotencyKey: string,
  queueRow?: { table: string; id: string },
): Promise<SendResult> {
  let claimed = false;
  if (queueRow) {
    const guardDb = { url: SUPABASE_URL!, key: SUPABASE_SERVICE_ROLE_KEY! };
    const claim = await claimSendDay(guardDb, to, queueRow.table, queueRow.id);
    if (claim === 'taken') {
      const next = nextCentralMorning(new Date()).toISOString();
      const moved = await supabaseQuery(`${queueRow.table}?id=eq.${queueRow.id}&status=eq.pending`, {
        method: 'PATCH',
        body: JSON.stringify({ scheduled_for: next, updated_at: new Date().toISOString() }),
      }).catch((err: unknown) => ({ ok: false, status: err instanceof Error ? err.message : 'error' }));
      if (!moved.ok) console.error(`nurture-emails: could not hold ${queueRow.table} ${queueRow.id} to tomorrow (${moved.status}); it is retried next run`);
      console.log(`nurture-emails: ${queueRow.table} ${queueRow.id} held to ${next} (already one Eden email today)`);
      return { ok: false, deferred: true };
    }
    claimed = claim === 'claimed';
  }
  const giveBack = async () => {
    if (claimed && queueRow) await releaseSendDay({ url: SUPABASE_URL!, key: SUPABASE_SERVICE_ROLE_KEY! }, queueRow.id);
  };
  try {
    const r = await sendEmailNow(to, subject, html, list, tags, idempotencyKey);
    if (!r.ok && !r.inFlight) await giveBack();
    return r;
  } catch (err) {
    await giveBack();
    throw err;
  }
}

async function sendEmailNow(
  to: string,
  subject: string,
  html: string,
  list: EmailList,
  tags: ResendTag[] | undefined,
  idempotencyKey: string,
): Promise<SendResult> {
  const { html: unsubHtml, headers: unsubHeaders } = await applyUnsub(html, to, list);
  // UTM tags on every edeninstitute.health link (founder rule 2026-10-08, _shared/email-utm.ts),
  // keyed off the same campaign/email_key tags the engagement dashboard uses. Every drip
  // this drains is 'nurture', the buyer sequence included (hard gate 2026-10-28: four
  // approved mediums); a sequence with no campaign tag is named by its list.
  const tagValue = (name: string) => tags?.find((t) => t.name === name)?.value;
  const finalHtml = tagEmailHtml(unsubHtml, {
    medium: 'nurture',
    content: tagValue('email_key') ?? list,
    campaign: tagValue('campaign') ?? list,
  });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      from: 'Camila at The Eden Institute <hello@edeninstitute.health>',
      reply_to: 'hello@edeninstitute.health',
      to: [to],
      subject,
      html: finalHtml,
      headers: unsubHeaders,
      ...(tags && tags.length ? { tags } : {}),
    }),
  });
  // A gateway 502/503 can answer with an HTML page; reading it as JSON must not
  // throw, or a transient outage would be recorded without its status.
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const conflict = readIdempotencyConflict(res.status, typeof data?.name === 'string' ? data.name : undefined);
    if (conflict === 'already_sent') {
      console.warn(`nurture-emails: Resend already took ${idempotencyKey}; not sent again, marking sent`);
      return { ok: true, duplicate: true };
    }
    if (conflict === 'in_flight') {
      console.log(`nurture-emails: ${idempotencyKey} is being sent by another run; left for that run`);
      return { ok: false, inFlight: true, status: res.status, name: data?.name, error: data?.message };
    }
    console.error('Email send failed:', res.status, JSON.stringify(data));
    return {
      ok: false,
      error: data?.message || `HTTP ${res.status}`,
      status: res.status,
      name: typeof data?.name === 'string' ? data.name : undefined,
    };
  }
  return { ok: true };
}

// A failed send: transient errors back off for up to 24 hours, permanent ones
// fail now (_shared/send-backoff.ts). Only a row that is marked failed counts in
// result.failed; a row that will be retried counts in result.retrying.
async function recordSendFailure(
  table: string,
  row: any,
  failure: SendFailure,
  result: QueueResult,
): Promise<void> {
  const now = new Date();
  const plan = planSendFailure(row, failure, now);
  try {
    const res = await supabaseQuery(`${table}?id=eq.${row.id}&status=eq.pending`, {
      method: 'PATCH',
      body: JSON.stringify({ ...plan.patch, updated_at: now.toISOString() }),
    });
    if (!res.ok) {
      // Left pending with its old next_attempt_at: it is simply tried again next tick.
      console.error(`nurture-emails: could not record failure on ${table} ${row.id} (${res.status})`);
    }
  } catch (err) {
    // Never let a lost PATCH end the whole drain run; same outcome as a non-ok PATCH.
    console.error(`nurture-emails: recording failure on ${table} ${row.id} threw:`, err instanceof Error ? err.message : String(err));
  }
  if (plan.action === 'retry') {
    result.retrying++;
  } else {
    result.failed++;
    if (plan.reason === 'window_expired') {
      console.error(`nurture-emails: ${table} ${row.id} gave up after 24h of retries: ${plan.patch.error_message}`);
    }
  }
}

// Voluntary per-list opt-out check (vs. the global unsubscribe handled by
// resend-webhook + the cancel_queued_emails_on_unsubscribe trigger).
//
// 2026-11-12 (area 5 F6): this check and isGloballyUnsubscribed / ownsBand /
// hasPreordered fail CLOSED. An unreadable answer used to read as "not opted out",
// so a database hiccup could email someone who had left. rowsOrThrow throws
// instead; every caller sits inside a drain's per-row try, which keeps the row
// pending and retries it like a failed send.
async function isUnsubscribed(email: string, list: EmailList): Promise<boolean> {
  const rows = rowsOrThrow(
    await supabaseQuery(
      `email_list_unsubscribes?email=eq.${encodeURIComponent(
        email.trim().toLowerCase(),
      )}&list=eq.${list}&select=email&limit=1`,
    ),
    `opt-out check (${list})`,
  );
  return rows.length > 0;
}

// 2026-11-17 (area 8 U3, founder tap "Let them back in"): the free-week and quiz drips ask
// public.email_send_blocked instead of the two checks above. The rule: an opt-out blocks every
// email queued BEFORE it; a sign-up AFTER it queued this row, so the row may send; a later
// opt-out blocks it again. A hard bounce, a spam complaint, a deleted contact or a global
// opt-out of unknown cause always blocks. queuedAt is the row's created_at; without one, any
// opt-out blocks. Fails CLOSED like the checks above: an unreadable answer throws, and the
// drain's per-row try keeps the row pending for the next tick.
async function sendBlocked(email: string, list: EmailList, queuedAt: unknown): Promise<boolean> {
  const at = typeof queuedAt === 'string' && queuedAt.trim() ? queuedAt : null;
  const res = await pgrstFetch(`${SUPABASE_URL}/rest/v1/rpc/email_send_blocked`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY!,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_email: email, p_list: list, p_queued_at: at }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || typeof body !== 'boolean') {
    throw new Error(`opt-out check (${list}): could not check (${res.status} ${JSON.stringify(body)?.slice(0, 200)})`);
  }
  return body;
}

interface QueueResult {
  processed: number;
  sent: number;
  failed: number;
  retrying: number;
  /** NEW-3: the queue could not be read this run (not the same as nothing due). */
  read_failed?: boolean;
}

async function drainNurtureQueue(): Promise<QueueResult> {
  const result: QueueResult = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const nowIso = new Date().toISOString();

  // Pull pending rows that are due. Order by scheduled_for ASC = oldest first.
  const rows = await supabaseQuery(
    `nurture_email_queue?status=eq.pending&scheduled_for=lte.${encodeURIComponent(
      nowIso,
    )}&${dueFilter(nowIso)}&order=scheduled_for.asc&limit=${QUEUE_BATCH}`,
  );

  if (!Array.isArray(rows)) {
    console.error(
      'drainNurtureQueue: unexpected query result',
      JSON.stringify(rows),
    );
    result.read_failed = true;
    return result;
  }

  console.log(`drainNurtureQueue: found ${rows.length} due rows`);

  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    result.processed++;
    try {
      // Enrich from quiz_completions (queue stores recipient_email +
      // constitution_pattern, but we need first_name + the rich
      // constitution_name/slug too, plus the purchase flags for suppression).
      const qcRows = await supabaseQuery(
        `quiz_completions?email=eq.${encodeURIComponent(
          row.recipient_email,
        )}&order=completed_at.desc&limit=1`,
      );
      if (!Array.isArray(qcRows) || qcRows.length === 0) {
        console.error(
          `drainNurtureQueue: no quiz_completions row for ${row.recipient_email}`,
        );
        await supabaseQuery(`nurture_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'failed',
            error_message: 'No quiz_completions row found',
            updated_at: new Date().toISOString(),
          }),
        });
        result.failed++;
        continue;
      }

      const qc = qcRows[0];
      const firstName = qc.first_name || 'friend';
      const nickname =
        qc.constitution_name ||
        qc.constitution_nickname ||
        row.constitution_pattern ||
        'Your Constitutional Type';
      const slug = qc.constitution_type || toSlug(nickname);

      // 2026-11-17 (area 8 U3): the quiz list AND the global opt-out (this drip never checked
      // global before: 9 quiz emails reached people who had left everything), by the queue
      // time rule in sendBlocked. Keep "unsubscribed" in the message: a later return looks for it.
      if (await sendBlocked(row.recipient_email, 'constitution', row.created_at)) {
        await supabaseQuery(`nurture_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'recipient unsubscribed (constitution or global), or bounced',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // Phase 1 behavioral suppression: don't re-pitch an already-purchased offer.
      const purchasedCourse = qc.purchased_course === true;
      const purchasedGuide = qc.purchased_guide === true;
      if (shouldSuppress(row.sequence_position, purchasedCourse, purchasedGuide)) {
        await supabaseQuery(`nurture_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: `suppressed: already purchased (course=${purchasedCourse}, guide=${purchasedGuide})`,
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // 2026-10-15: positions 2-4 are the approved quiz track (lead-track-templates.ts).
      // Position 4 goes only to someone who tapped Yes on position 2's children question.
      if (row.sequence_position === 4 && !(await saidYesToChildren(row.recipient_email))) {
        await supabaseQuery(`nurture_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'no Yes to the children question',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      let built: { subject: string; html: string };
      switch (row.sequence_position) {
        case 2:
          built = buildQuizEmail2(firstName, nickname, slug, await childrenAnswerUrls(row.recipient_email, 'quiz'));
          break;
        case 3:
          built = buildQuizEmail3(firstName, nickname, slug, purchasedGuide);
          break;
        case 4:
          built = buildParentsEmail(firstName, 'quiz');
          break;
        case 5:
          built = buildNurtureArc1(firstName, nickname, slug);
          break;
        case 6:
          built = buildNurtureArc2(firstName, nickname, slug);
          break;
        case 7:
          built = buildNurtureArc3(firstName, nickname, slug);
          break;
        default:
          console.error(
            `drainNurtureQueue: unknown sequence_position ${row.sequence_position}`,
          );
          await supabaseQuery(`nurture_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'failed',
              error_message: `Unknown sequence_position ${row.sequence_position}`,
              updated_at: new Date().toISOString(),
            }),
          });
          result.failed++;
          continue;
      }

      const emailKey =
        CONSTITUTION_KEY_BY_POS[row.sequence_position] ??
        `constitution_pos${row.sequence_position}`;
      sendAttempted = true;
      const send = await sendEmail(
        row.recipient_email,
        built.subject,
        built.html,
        'constitution',
        engagementTags('constitution', emailKey),
        dripIdempotencyKey('nurture_email_queue', row.id, row.retry_count),
        { table: 'nurture_email_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        await markSent('nurture_email_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('nurture_email_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }

      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainNurtureQueue: row ${row.id} threw:`, message);
      // Thrown before or during the send (network, a gateway error on a lookup):
      // no response from Resend, so it is treated as transient.
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: nurture_email_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('nurture_email_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }

  return result;
}

// ── Lead tracks and the refund note (2026-10-15) ──────────────────────────────
// public.followup_email_queue: the Back to Eden Chapter 1 track (positions 2-4, enqueued by
// resend-waitlist) and the refund note (position 1, enqueued by trg_enqueue_refund_note 3 days
// after a full refund). Copy approved in the founder's inbox 2026-10-15.

// 2026-11-16 (area 6 N3): fails CLOSED. An unreadable answer used to read as "no Yes",
// and position 4 was CANCELLED for good for a family who had tapped Yes. Now it throws;
// both callers sit inside a drain's per-row try, which keeps the row pending and retries
// it like a failed send.
async function saidYesToChildren(email: string): Promise<boolean> {
  const rows = rowsOrThrow(
    await supabaseQuery(
      `children_at_home_answers?email=eq.${encodeURIComponent(email.trim().toLowerCase())}&select=has_children&limit=1`,
    ),
    'children answer check',
  );
  return rows[0]?.has_children === true;
}

async function isGloballyUnsubscribed(email: string): Promise<boolean> {
  const gone = rowsOrThrow(
    await supabaseQuery(
      `waitlist_signups?email=ilike.${encodeURIComponent(escapeLikePattern(email))}&unsubscribed_at=not.is.null&select=email&limit=1`,
    ),
    'global opt-out check',
  );
  return gone.length > 0;
}

// The refund email's own name rule (order-messages buildRefundEmail): the shipping name, else
// the billing name Stripe collected, else "there".
// deno-lint-ignore no-explicit-any
function orderFirstName(order: any): string {
  const ship = String(order?.shipping_name ?? '').trim().split(/\s+/)[0];
  const bill = String(order?.raw?.customer_details?.name ?? '').trim().split(/\s+/)[0];
  return ship || bill || 'there';
}

// A test refund never gets a note: internal addresses, internal testers, internal payments.
async function isTestRefund(email: string, paymentIntent: unknown): Promise<boolean> {
  if (/@(edeninstitute\.health|example\.test)$/i.test(email)) return true;
  const tester = await supabaseQuery(
    `internal_testers?email=eq.${encodeURIComponent(email.trim().toLowerCase())}&select=email&limit=1`,
  );
  if (Array.isArray(tester) && tester.length > 0) return true;
  if (paymentIntent) {
    const internal = await supabaseQuery(
      `payments?stripe_payment_intent_id=eq.${encodeURIComponent(String(paymentIntent))}&is_internal=eq.true&select=id&limit=1`,
    );
    if (Array.isArray(internal) && internal.length > 0) return true;
  }
  return false;
}

// ── Purchase tracks (2026-10-15, migration 20261015200000) ────────────────────
// Enrolled by trg_purchase_tracks_on_order; copy approved in the founder's inbox 2026-10-15
// (_shared/purchase-track-templates.ts). Every send re-checks the facts the enroll-time
// decision rested on: what the family owns now, the children answer, the list they are on.
const PURCHASE_TRACKS = new Set([
  'starter_weeks10', 'second_band_starter', 'print_review', 'two_band_print', 'book_buyer', 'guide_buyer',
]);
const BOOK_KEYS = [
  'bte_paperback_print', 'bte_study_journal_print', 'bte_study_guide_print',
  'bte_paperback_digital', 'bte_study_journal_digital', 'bte_study_guide_digital',
];
const CURRICULUM_KEYS = [
  'sprouts_starter_unit', 'seedlings_starter_unit', 'sprouts_print_set', 'seedlings_print_set', 'both_bands_print_set',
];

function bandOfKey(key: string): Band | 'both' | null {
  if (key === 'both_bands_print_set') return 'both';
  if (key.startsWith('sprouts_')) return 'sprouts';
  if (key.startsWith('seedlings_')) return 'seedlings';
  return null;
}

function otherBand(band: Band): Band {
  return band === 'sprouts' ? 'seedlings' : 'sprouts';
}

function printKeys(band: Band): string[] {
  return [`${band}_print_set`, 'both_bands_print_set'];
}

function editionOfKey(key: string): BookEdition {
  if (key.startsWith('bte_study_journal')) return 'study_journal';
  if (key.startsWith('bte_study_guide')) return 'study_guide';
  return 'paperback';
}

/** A paid, live order for any of these lookup keys at this address. */
async function ownsAny(email: string, keys: string[]): Promise<boolean> {
  const rows = await supabaseQuery(
    `orders?customer_email=ilike.${encodeURIComponent(escapeLikePattern(email))}&payment_status=eq.paid` +
      `&status=not.in.(cancelled,refunded)&lookup_key=in.(${keys.join(',')})&select=id&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * Does this family already have the band's full year, printed or online (2026-12-29)? An unreadable answer
 * throws, so the row waits and retries: a family who bought the year must never be sold it again.
 */
async function hasFullYear(email: string, band: Band): Promise<boolean> {
  const who = encodeURIComponent(escapeLikePattern(email));
  const printed = await supabaseQuery(
    `orders?customer_email=ilike.${who}&payment_status=in.(paid,no_payment_required)` +
      `&status=not.in.(cancelled,refunded)&lookup_key=in.(${printKeys(band).join(',')})&select=id&limit=1`,
  );
  if (!Array.isArray(printed)) throw new Error('full-year check: orders could not be read');
  if (printed.length > 0) return true;
  const online = await supabaseQuery(
    `online_year_licenses?select=id,online_year_parents!inner(email)&band=eq.${band}&status=eq.active` +
      `&online_year_parents.email=ilike.${who}&limit=1`,
  );
  if (!Array.isArray(online)) throw new Error('full-year check: Online Year licenses could not be read');
  return online.length > 0;
}

/**
 * This Starter order's own $39 code while it can still be used, else null (gifted and scholarship Starters never
 * had one). Throws when unreadable: a family with a credit must not be quoted the regular price.
 */
async function unspentStarterCredit(orderId: string | null): Promise<string | null> {
  if (!orderId) return null;
  const rows = await supabaseQuery(
    `starter_credits?order_id=eq.${encodeURIComponent(orderId)}&redeemed_at=is.null&deactivated_at=is.null&amount_cents=eq.3900&select=code&limit=1`,
  );
  if (!Array.isArray(rows)) throw new Error('starter credit could not be read');
  return rows[0]?.code ? String(rows[0].code) : null;
}

/** The day-2 children answer: true, false, or null when they never tapped. */
async function childrenAnswer(email: string): Promise<boolean | null> {
  const rows = await supabaseQuery(
    `children_at_home_answers?email=eq.${encodeURIComponent(email.trim().toLowerCase())}&select=has_children&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0 ? rows[0].has_children === true : null;
}

async function onHomeschoolList(email: string): Promise<boolean> {
  const rows = await supabaseQuery(
    `waitlist_signups?email=ilike.${encodeURIComponent(escapeLikePattern(email))}&entry_funnel=eq.edens_table&select=email&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

/** Already got the approved parents email from the quiz or the Chapter 1 track. */
async function gotParentsEmail(email: string): Promise<boolean> {
  const quiz = await supabaseQuery(
    `nurture_email_queue?recipient_email=ilike.${encodeURIComponent(escapeLikePattern(email))}&sequence_position=eq.4&status=eq.sent&select=id&limit=1`,
  );
  if (Array.isArray(quiz) && quiz.length > 0) return true;
  const ch = await supabaseQuery(
    `followup_email_queue?recipient_email=eq.${encodeURIComponent(email.trim().toLowerCase())}&track=eq.back_to_eden_ch1&sequence_position=eq.4&status=eq.sent&select=id&limit=1`,
  );
  return Array.isArray(ch) && ch.length > 0;
}

/** The Founding 50 invite goes only to a family who never got a Founding Family note. */
async function hadFoundingFamilyNote(email: string): Promise<boolean> {
  const rows = await supabaseQuery(
    `founding_family_queue?recipient_email=eq.${encodeURIComponent(email.trim().toLowerCase())}&status=eq.sent&select=id&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function groupInviteOpen(): Promise<boolean> {
  const rows = await supabaseQuery('founding_family_settings?select=group_invite_open&limit=1');
  return Array.isArray(rows) && rows[0]?.group_invite_open !== false;
}

/** The order had a print the print shop cancelled (its buyer notice is in message_log). */
async function printShopCancelled(orderId: string | null): Promise<boolean> {
  if (!orderId) return false;
  const rows = await supabaseQuery(
    `message_log?order_id=eq.${encodeURIComponent(orderId)}&template_key=eq.${PRINT_CANCELLED_TEMPLATE}&status=eq.sent&select=id&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

type PurchaseDecision =
  | { built: { subject: string; html: string }; campaign: string }
  | { cancel: string };

// deno-lint-ignore no-explicit-any
async function buildPurchaseTrackEmail(row: any, email: string): Promise<PurchaseDecision> {
  const order = row.orders;
  const key = String(order?.lookup_key ?? '');
  const band = bandOfKey(key);
  const pos = Number(row.sequence_position);
  const first = String(row.first_name ?? '');

  switch (row.track) {
    case 'starter_weeks10': {
      if (band !== 'sprouts' && band !== 'seedlings') return { cancel: `not a Starter order (${key})` };
      if (pos !== 1 && pos !== 2) break;
      if (await hasFullYear(email, band)) return { cancel: `already has the full ${band} year` };
      const credit = await unspentStarterCredit(row.order_id);
      return {
        built: pos === 1 ? buildStarterWeeks10Email(first, band, credit) : buildStarterWeek8Email(first, band, credit),
        campaign: 'starter',
      };
    }
    case 'second_band_starter': {
      if (band !== 'sprouts' && band !== 'seedlings') return { cancel: `not a Starter order (${key})` };
      if (pos === 1) return { built: buildSecondBandStarterThanks(first, band, otherBand(band)), campaign: 'second_band' };
      if (pos === 2) return { built: buildSecondBandStarterCheckIn(first, band), campaign: 'second_band' };
      if (pos === 3 || pos === 4) {
        if (await hasFullYear(email, band)) return { cancel: `already has the full ${band} year` };
        const credit = await unspentStarterCredit(row.order_id);
        return {
          built: pos === 3 ? buildStarterWeeks10Email(first, band, credit, true) : buildStarterWeek8Email(first, band, credit),
          campaign: 'second_band',
        };
      }
      break;
    }
    case 'print_review': {
      if (band !== 'sprouts' && band !== 'seedlings') return { cancel: `not a one-band printed order (${key})` };
      return { built: buildPrintReviewAsk(first, band), campaign: 'printed_year' };
    }
    case 'two_band_print': {
      if (pos === 1) {
        if (band === 'both') {
          const invite = (await groupInviteOpen()) && !(await hadFoundingFamilyNote(email));
          return { built: buildTwoBandPrintThanks(first, { kind: 'both' }, invite), campaign: 'two_bands' };
        }
        if (band !== 'sprouts' && band !== 'seedlings') return { cancel: `not a printed order (${key})` };
        return {
          built: buildTwoBandPrintThanks(first, { kind: 'second', band, owned: otherBand(band) }, false),
          campaign: 'two_bands',
        };
      }
      if (pos === 2) return { built: buildTwoBandRhythm(first), campaign: 'two_bands' };
      if (pos === 3) return { built: buildTwoBandWords(first), campaign: 'two_bands' };
      break;
    }
    case 'book_buyer': {
      const print = key.endsWith('_print');
      if (pos === 1) return { built: buildBookThanks(first, editionOfKey(key), print), campaign: 'back_to_eden_buyer' };
      if (pos === 2) return { built: buildBookTenets(first, print), campaign: 'back_to_eden_buyer' };
      if (pos === 3) return { built: buildBookWords(first, print), campaign: 'back_to_eden_buyer' };
      break;
    }
    case 'guide_buyer': {
      const md = order?.raw?.metadata ?? {};
      // Never guess a pattern: no resolvable guide, no email (the delivery rule in stripe-webhook).
      const guide = getGuideByNickname(String(md.constitution_nickname ?? '')) ??
        getGuideBySlug(String(md.constitution_type ?? ''));
      if (!guide) return { cancel: 'guide pattern not resolvable from the order' };
      if (pos === 1) return { built: buildGuideHowTo(first, guide.nickname, guide.slug), campaign: 'guide_buyer' };
      if (pos === 2) {
        if (await ownsAny(email, BOOK_KEYS)) return { cancel: 'owns Back to Eden' };
        return { built: buildGuideBook(first, guide.nickname), campaign: 'guide_buyer' };
      }
      if (pos === 3) {
        const answer = await childrenAnswer(email);
        if (answer === false) return { cancel: 'answered No to the children question' };
        if (await onHomeschoolList(email)) return { cancel: 'already has the free week (homeschool list)' };
        if (await ownsAny(email, CURRICULUM_KEYS)) return { cancel: 'owns the curriculum' };
        if (await gotParentsEmail(email)) return { cancel: 'already got the parents email from a lead track' };
        return { built: buildGuideParents(first, answer === true), campaign: 'guide_buyer' };
      }
      break;
    }
  }
  return { cancel: `unknown track/position ${row.track}/${pos}` };
}

const FOLLOWUP_BATCH = 50;

async function drainFollowupQueue(): Promise<QueueResult> {
  const result: QueueResult = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const nowIso = new Date().toISOString();
  const rows = await supabaseQuery(
    `followup_email_queue?select=id,recipient_email,first_name,track,sequence_position,order_id,retry_count,first_failed_at,orders(status,raw,shipping_name,lookup_key)` +
      `&status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}&${dueFilter(nowIso)}` +
      `&order=scheduled_for.asc&limit=${FOLLOWUP_BATCH}`,
  );
  if (!Array.isArray(rows)) {
    console.error('drainFollowupQueue: unexpected query result', JSON.stringify(rows));
    result.read_failed = true;
    return result;
  }
  if (rows.length > 0) console.log(`drainFollowupQueue: found ${rows.length} due rows`);

  const cancel = async (id: string, why: string) => {
    await supabaseQuery(`followup_email_queue?id=eq.${id}&status=eq.pending`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled', error_message: why, updated_at: new Date().toISOString() }),
    });
  };

  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    result.processed++;
    try {
      const email = String(row.recipient_email);
      const pos = Number(row.sequence_position);
      let built: { subject: string; html: string } | null = null;
      let list: EmailList = 'homeschool';
      let tags: ResendTag[] = [];

      if (row.track === 'back_to_eden_ch1') {
        if (await isUnsubscribed(email, 'homeschool')) {
          await cancel(row.id, 'recipient unsubscribed (homeschool)');
          continue;
        }
        if (await isGloballyUnsubscribed(email)) {
          await cancel(row.id, 'recipient unsubscribed or bounced (global)');
          continue;
        }
        const firstName = row.first_name || 'friend';
        if (pos === 2) {
          built = buildChapterEmail2(firstName, await childrenAnswerUrls(email, 'back_to_eden_ch1'));
        } else if (pos === 3) {
          built = buildChapterEmail3(firstName);
        } else if (pos === 4) {
          if (!(await saidYesToChildren(email))) {
            await cancel(row.id, 'no Yes to the children question');
            continue;
          }
          built = buildParentsEmail(firstName, 'chapter');
        }
        list = 'homeschool';
        tags = engagementTags('back_to_eden', `back_to_eden_${pos}`);
      } else if (row.track === 'refund_note' && pos === 1) {
        const order = row.orders;
        if (order?.status !== 'refunded') {
          await cancel(row.id, `order is ${order?.status ?? 'missing'}, not refunded`);
          continue;
        }
        if (await isTestRefund(email, order?.raw?.payment_intent)) {
          await cancel(row.id, 'internal/test refund');
          continue;
        }
        // Founder 2026-10-15: they did not choose to leave, so no "what didn't fit" note.
        if (await printShopCancelled(row.order_id)) {
          await cancel(row.id, 'the print shop cancelled the print; no refund note');
          continue;
        }
        if (await isUnsubscribed(email, 'postpurchase')) {
          await cancel(row.id, 'recipient unsubscribed (postpurchase)');
          continue;
        }
        if (await isGloballyUnsubscribed(email)) {
          await cancel(row.id, 'recipient unsubscribed or bounced (global)');
          continue;
        }
        built = buildRefundNote(orderFirstName(order));
        list = 'postpurchase';
        tags = engagementTags('refund', 'refund_note');
      } else if (PURCHASE_TRACKS.has(row.track)) {
        const order = row.orders;
        if (!order) {
          await cancel(row.id, 'order missing');
          continue;
        }
        if (order.status === 'refunded' || order.status === 'cancelled') {
          await cancel(row.id, `order ${order.status}`);
          continue;
        }
        if (await isTestRefund(email, order.raw?.payment_intent)) {
          await cancel(row.id, 'internal/test order');
          continue;
        }
        if (await isUnsubscribed(email, 'postpurchase')) {
          await cancel(row.id, 'recipient unsubscribed (postpurchase)');
          continue;
        }
        if (await isGloballyUnsubscribed(email)) {
          await cancel(row.id, 'recipient unsubscribed or bounced (global)');
          continue;
        }
        const decision = await buildPurchaseTrackEmail(row, email);
        if ('cancel' in decision) {
          await cancel(row.id, decision.cancel);
          continue;
        }
        built = decision.built;
        list = 'postpurchase';
        tags = engagementTags(decision.campaign, `${row.track}_${pos}`);
      }

      if (!built) {
        await supabaseQuery(`followup_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'failed',
            error_message: `unknown track/position ${row.track}/${pos}`,
            updated_at: new Date().toISOString(),
          }),
        });
        result.failed++;
        continue;
      }

      sendAttempted = true;
      const send = await sendEmail(
        email,
        built.subject,
        built.html,
        list,
        tags,
        dripIdempotencyKey('followup_email_queue', row.id, row.retry_count),
        { table: 'followup_email_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        await markSent('followup_email_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('followup_email_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }
      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainFollowupQueue: row ${row.id} threw:`, message);
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: followup_email_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('followup_email_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }
  return result;
}

interface LegacyResult {
  sent: number;
  candidates: number;
  read_failed?: boolean;
}

// 2026-10-15, founder rule ("nobody should finish the old nurture sequences"): every event
// gets 3-4 emails, then the shared Friday list. The quiz drip ends after Email 4 (day 6), so
// the day-8 Email 5 is retired. Flip back to false only on the founder's say-so.
const LEGACY_EMAIL5_RETIRED = true;

async function legacyEmail5(): Promise<LegacyResult> {
  if (LEGACY_EMAIL5_RETIRED) return { sent: 0, candidates: 0 };
  const rows = await supabaseQuery(
    'quiz_completions?email_5_sent_at=is.null&email_4_sent_at=not.is.null&purchased_course=eq.false&purchased_guide=eq.false&limit=50',
  );

  if (!Array.isArray(rows)) {
    console.error('legacyEmail5: unexpected query result', JSON.stringify(rows));
    return { sent: 0, candidates: 0, read_failed: true };
  }

  const candidates = rows.length;
  let sent = 0;
  const now = new Date();

  for (const row of rows) {
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    const completedAt = new Date(row.completed_at);
    const hoursSince =
      (now.getTime() - completedAt.getTime()) / (1000 * 60 * 60);
    if (hoursSince < 192) continue;
    if (row.purchased_course) continue;
    if (row.purchased_guide) continue;
    if (await isUnsubscribed(row.email, 'constitution')) continue;

    const nickname =
      row.constitution_name ||
      row.constitution_nickname ||
      'Your Constitutional Type';
    const slug = row.constitution_type || toSlug(nickname);
    const { subject, html } = buildNurtureEmail5(nickname, slug);

    const send = await sendEmail(
      row.email,
      subject,
      html,
      'constitution',
      engagementTags('constitution', 'constitution_5'),
      // Retired path (LEGACY_EMAIL5_RETIRED); one attempt per row, so attempt 0.
      dripIdempotencyKey('quiz_completions_email5', row.id, 0),
    );
    if (send.ok) {
      await markSent('quiz_completions', row.id, { email_5_sent_at: now.toISOString() });
      sent++;
    }
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
  }

  return { sent, candidates };
}

type MagnetResult = QueueResult;

// Story-move cutoff: the read-aloud story now ships with Week 2 (Email 2), not
// Week 1 (Email 1). Magnet queue rows created at/after this timestamp were
// enqueued by the post-deploy resend-waitlist whose Week-1 email no longer
// carries the story, so their Week-2 email includes it. Rows created before this
// (last week's ~1,100 leads) already received the story in Week 1 and are NOT
// re-sent it. Set this AT OR BEFORE the deploy moment — never after: a signup
// between this cutoff and the actual deploy harmlessly receives the story in
// both weeks, whereas a cutoff later than the deploy would leave a brand-new
// lead with no story at all.
const STORY_CUTOFF_MS = Date.parse('2026-06-06T22:38:00Z');

// Next-morning nudge after a free week (founder-approved copy, 2026-10-14, Gina's punchlist recs
// #352, from Gina Steffy's Oct 13 advice: "it's in your email, don't leave it there", print it
// today, a highlighter pass tonight, invite questions). Position 1, about 18 hours after the
// download. Same plain look as the day-7 check-in, so it reads like a note and earns a reply.
// It sells nothing. The one link is in the first two sentences (readers rarely click lower)
// and goes to the band's download page, never a raw PDF. Every plant, supply and day is read
// off that band's Week 1 Teacher's Guide; change it if Week 1 changes. No em dashes.
function buildFreeWeekNextMorningEmail(
  rawFirstName: string | null,
  band: 'sprouts' | 'seedlings',
  // 2026-12-06 (Lane 1, review page QCHDmDjsyVXp69pmNt3hAj): one ESA P.S. after the signature, left off for owners.
  ps: FreeWeekPs | null = null,
): { subject: string; html: string } {
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const greeting = name && name.toLowerCase() !== 'friend' ? `Hi ${name}!` : 'Hi there!';
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const page = band === 'sprouts'
    ? 'https://edeninstitute.health/freebies/sprouts-week-1'
    : 'https://edeninstitute.health/freebies/seedlings-week-1';
  const link = `<a href="${page}" style="color:#2E3D32;text-decoration:underline;">Open your Week 1 downloads</a>`;
  const s = band === 'sprouts'
    ? {
      plant: 'lavender',
      print: 'the Teacher&rsquo;s Guide, the Student Notebook and Meet the Family, the read-aloud',
      monday: 'grab a highlighter and read through Monday in the guide. Mark the questions you want to ask.',
      lab: 'Then check Wednesday&rsquo;s supply list: dried lavender buds, a mug, hot water, honey, and a small square of cloth with a tie. That&rsquo;s your first Kitchen Lab. Hot water pulls the scent out of the buds while your child times a five-minute steep.',
    }
    : {
      plant: 'elderberry',
      print: 'the Teacher&rsquo;s Guide, the Student Notebook and Story Seven, the bonus read-aloud',
      monday: 'grab a highlighter and read through Monday in the guide, where you read Psalm 100 together. Mark the questions you want to ask.',
      lab: 'Then check Wednesday&rsquo;s supply list: 1 cup dried elderberries, 4 cups water, 1 cup honey, a pot, a strainer, a clean jar, and tape and a marker for the label. That&rsquo;s your first Kitchen Lab. Simmering pulls the berries&rsquo; deep purple into the syrup. Elderberries are always cooked, never eaten raw; the guide&rsquo;s safety notes are right on that page.',
    };
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">Print it today, highlight it tonight.</div>
<div style="max-width:560px;">
${para(greeting)}
${para(`Your free ${s.plant} week is in your email. Don&rsquo;t leave it there! All three files are on one page: ${link}.`)}
${para(`<strong>Today:</strong> print ${s.print}.`)}
${para(`<strong>Tonight, after dinner:</strong> ${s.monday}`)}
${para(s.lab)}
${para('Already have a curriculum? Keep it. This sits right beside it.')}
${para('Hit reply and tell me what you&rsquo;re wondering. Your reply comes straight to me.')}
${para('Camila')}
${ps ? para(freeWeekPsHtml(ps, '#2E3D32')) : ''}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: "Don't leave it in your inbox", html };
}

// Day-10 Starter note after a free week (DRAFT 2026-10-14, founder asked for a Starter email
// after Day 7). Same plain look as the next-morning note and the check-in. Link in the first
// three lines, two links in all, one ask. Every plant and day is from the Week 1-9 Teacher's
// Guides (Sprouts roster; Seedlings spine). No deadline (there is none). No em dashes.
// 2026-11-27 (punch #482, decision 3): one credit line, since a family-paid Starter's $39 now comes off
// the same band's printed set (founder 2026-11-22). Was "No credit wording" under the 2026-09-14 law.
function buildFreeWeekStarterEmail(
  rawFirstName: string | null,
  band: 'sprouts' | 'seedlings',
): { subject: string; html: string } {
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const greeting = name && name.toLowerCase() !== 'friend' ? `Hi ${name}!` : 'Hi there!';
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const a = (text: string, url: string) => `<a href="${url}" style="color:#2E3D32;text-decoration:underline;">${text}</a>`;
  const url = band === 'sprouts' ? 'https://edeninstitute.health/starter' : 'https://edeninstitute.health/starter/seedlings';
  const s = band === 'sprouts'
    ? {
      pre: 'Chamomile, lemon balm, peppermint and six more plants, ready tonight.',
      plant: 'lavender',
      band: 'Sprouts',
      weeks: 'Week 2 is chamomile. Then lemon balm, peppermint, calendula, plantain, fennel and slippery elm, and in week 9 your kids meet marshmallow root. They fill a jar with cool water in the morning, leave it alone, and come back hours later to taste what waiting made.',
      shape: 'It is the same rhythm you just tried: meet the plant in a story on Monday, look close and sketch on Tuesday, a Kitchen Lab on Wednesday, history and art on Thursday, and outside on Friday. Every word you say is written out for you.',
      stories: 'the four read-aloud stories that fall in those weeks',
    }
    : {
      pre: 'Tulsi, ginger, sage and six more plants, ready tonight.',
      plant: 'elderberry',
      band: 'Seedlings',
      weeks: 'Week 2 is tulsi. Then ginger, astragalus, echinacea, reishi, goldenrod and sage, and week 9 is willow bark. In sage week your kids cover dried sage leaves with honey in a jar, label it, and open it two weeks later.',
      shape: 'Each week your child studies one plant, writes a hypothesis when a jar is sealed, and checks it when the jar opens. Every daily lesson is written out in the Teacher&rsquo;s Guide, ready to open and teach.',
      stories: 'the read-aloud storybook for those weeks',
    };
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">${s.pre}</div>
<div style="max-width:560px;">
${para(greeting)}
${para(`If ${s.plant} week went well at your house, here is what comes next. Weeks 1 through 9 of ${s.band} are a $39 download, and you could start tonight: ${a('see weeks 1 to 9', url)}.`)}
${para(s.weeks)}
${para(s.shape)}
${para(`You get the Teacher&rsquo;s Guide, the Student Notebook and ${s.stories}, as PDFs you print at home. Print it again for the next child as often as you like.`)}
${para(`And if you go on to the printed ${s.band} year later, the $39 you paid comes off it, so the set is $210 instead of $249.`)}
${para(`${a(`Start ${s.band} weeks 1 to 9 for $39`, url)}`)}
${para('Not ready? That is okay. Your free week is still yours, and I will keep sending you a plant idea every Friday.')}
${para('Camila')}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: 'What weeks 2 through 9 look like', html };
}

// Day-10 Starter note, version B (DRAFT 2026-12-05, Lane 1, LEAN PLAN "rebuild the free-week Starter offer").
// 30 days to 12/5: version A went to 166 families, 66 opened, 1 clicked to Starter, 0 Starter sales since 9/30.
// B changes three things at once (volume is too small to test them one by one): it does not assume the family
// finished week 1 (the Lesson 5 emails are opened by far fewer families than Lesson 1), it is shorter, and it
// carries one permissioned family quote (web/lib/familyQuotes.ts, Lynn, written permission 2026-11-30), word for
// word with the cut marked. Same price, credit line, sender, footer and two links as A. No em dashes.
function buildFreeWeekStarterEmailV2(
  rawFirstName: string | null,
  band: 'sprouts' | 'seedlings',
): { subject: string; html: string } {
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const greeting = name && name.toLowerCase() !== 'friend' ? `Hi ${name}!` : 'Hi there!';
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const a = (text: string, url: string) => `<a href="${url}" style="color:#2E3D32;text-decoration:underline;">${text}</a>`;
  const url = band === 'sprouts' ? 'https://edeninstitute.health/starter' : 'https://edeninstitute.health/starter/seedlings';
  const s = band === 'sprouts'
    ? {
      plant: 'lavender',
      band: 'Sprouts',
      next: 'Week 2 is chamomile, and every word you say is written out for you.',
      stories: 'the four read-aloud stories that fall in those weeks',
    }
    : {
      plant: 'elderberry',
      band: 'Seedlings',
      next: 'Week 2 is tulsi, and every daily lesson is written out in the Teacher&rsquo;s Guide, ready to open and teach.',
      stories: 'the read-aloud storybook for those weeks',
    };
  const quote =
    '&hellip;My biggest takeaway, though, was realizing I didn&rsquo;t have to know everything to teach my children. I didn&rsquo;t need all the answers; I could learn right alongside them.';
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">Finished ${s.plant} week, or still getting to it? Here is what comes next.</div>
<div style="max-width:560px;">
${para(greeting)}
${para(`Maybe you finished ${s.plant} week already, or maybe it is printed and waiting for the right Monday. Either way, here is what comes next.`)}
${para(`Weeks 1 through 9 of ${s.band} are a $39 download you can open tonight: ${a(`start ${s.band} weeks 1 to 9`, url)}.`)}
${para(s.next)}
${para('A mom of three who used the lessons with her kids wrote me this:')}
<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 4px 0;padding-left:12px;border-left:3px solid #DCE3D5;font-style:italic;">&ldquo;${quote}&rdquo;</p>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#555555;margin:0 0 14px 0;padding-left:12px;">Lynn Benson, The Roaming Mama, who used the free six-week sample</p>
${para(`You get the Teacher&rsquo;s Guide, the Student Notebook and ${s.stories}, as PDFs you print at home, for every child you teach.`)}
${para(`And if you go on to the printed ${s.band} year later, the $39 you paid comes off it, so the set is $210 instead of $249.`)}
${para(`${a(`Start ${s.band} weeks 1 to 9 for $39`, url)}`)}
${para('Not ready? That is okay. Your free week is still yours, and I will keep sending you a plant idea every Friday.')}
${para('Camila')}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: 'Ready for week 2?', html };
}

// Day-10 A/B split (2026-12-05). Must be INDEPENDENT of day7Variant, or every Day 7 B family would also get
// Day 10 B and neither test could be read. FNV-1a's LOW bit is only the XOR of the characters' low bits (the
// prime is odd), so salting and taking h % 2 again gives the same or the inverted split, never an independent
// one. This reads bit 16 of the salted hash instead: on 5,000 synthetic and the 100 real Day 7 addresses the
// four Day7 x Day10 cells come out about equal. Python twin in the Day 7 research MD. Do not change mid-test.
function day10Variant(email: string): 'A' | 'B' {
  let h = 0x811c9dc5;
  for (const ch of `${email.trim().toLowerCase()}#day10`) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ((h >>> 16) & 1) === 0 ? 'A' : 'B';
}

// Day-7 check-in after a free week (founder-approved copy, 2026-09-24). Deliberately
// plain: no header, no button, no link in the body, because it is meant to read
// like a note from Camila and to earn a reply (reply_to is hello@). The footer
// keeps the provenance line, postal address and unsubscribe link the law needs.
// It never claims a human typed it; "your reply comes straight to me" is true.
// Lives here rather than in _shared so no other function needs a redeploy.
function buildFreeWeekCheckinEmail(
  rawFirstName: string | null,
  band: 'sprouts' | 'seedlings',
): { subject: string; html: string } {
  const plant = band === 'sprouts' ? 'lavender' : 'elderberry';
  const starterUrl = band === 'sprouts'
    ? 'https://edeninstitute.health/starter'
    : 'https://edeninstitute.health/starter/seedlings';
  const starterLink = `<a href="${starterUrl}" style="color:#2E3D32;text-decoration:underline;">weeks 1 to 9 are here</a>`;
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const greeting = name && name.toLowerCase() !== 'friend' ? `Hi ${name}!` : 'Hi there!';
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="max-width:560px;">
${para(greeting)}
${para(`This is Camila from Eden&rsquo;s Table. You grabbed our free ${plant} week about a week ago and I wanted to check in. Did you get to try it with your kids?`)}
${para(`I&rsquo;d really love to hear how it went, the good and the not so good. And if you&rsquo;d let me share your words with other moms, just say so. And if you&rsquo;re wondering what comes after week 1, just hit reply. Your reply comes straight to me.`)}
${para('Camila')}
${para(`P.S. If your kids want to keep going, ${starterLink} as a $39 download.`)}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: `How did the ${plant} week go?`, html };
}

// Day-7 check-in, version B (founder chose "Use this draft" + "Let's do A/B testing" on the
// Lane FW review page, 2026-11-16). The 9/24 copy above (version A) drew 46% opens and 0
// replies in ~110 sends, while a hand-sent note with ONE easy question earned replies. B asks
// for a one-word reply first, then two feedback questions, then a real-photo + words
// permission ask tied to Wednesday's Kitchen Lab (lab wording matches
// buildFreeWeekNextMorningEmail). Same subject, sender, footer and $39 P.S. as A. No em dashes.
function buildFreeWeekCheckinEmailV2(
  rawFirstName: string | null,
  band: 'sprouts' | 'seedlings',
): { subject: string; html: string } {
  const plant = band === 'sprouts' ? 'lavender' : 'elderberry';
  const photo = band === 'sprouts'
    ? 'And if you did the lavender steep on Wednesday, I&rsquo;d love to see a picture. Hands, mugs and notebook pages are perfect if you&rsquo;d rather keep faces out of it.'
    : 'And if you made the elderberry syrup on Wednesday, I&rsquo;d love to see a picture. Hands, jars and notebook pages are perfect if you&rsquo;d rather keep faces out of it.';
  const starterUrl = band === 'sprouts'
    ? 'https://edeninstitute.health/starter'
    : 'https://edeninstitute.health/starter/seedlings';
  const starterLink = `<a href="${starterUrl}" style="color:#2E3D32;text-decoration:underline;">weeks 1 to 9 are here</a>`;
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const greeting = name && name.toLowerCase() !== 'friend' ? `Hi ${name}!` : 'Hi there!';
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">A one-word reply is perfect.</div>
<div style="max-width:560px;">
${para(greeting)}
${para(`It&rsquo;s Camila from Eden&rsquo;s Table. Quick question about the free ${plant} week: did you get to try it?`)}
${para('Just hit reply with one word: yes, started, or not yet. Your reply comes straight to me.')}
${para('If you tried it, tell me what your kids liked best and what was hard. The hard parts help me the most!')}
${para(`${photo} Just tell me it&rsquo;s okay to share your picture or your words with other moms. I&rsquo;ll only ever use your first name.`)}
${para('Camila')}
${para(`P.S. If your kids want to keep going, ${starterLink} as a $39 download.`)}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: `How did the ${plant} week go?`, html };
}

// The Day-7 A/B split (day7Variant, 2026-11-16) ended 2026-12-14: every family gets version A. The hash
// (FNV-1a 32-bit over the trimmed, lowercased address, even = A) is kept in git history for reading old sends.

// Lock #83 / Phase 3.1.2: drains public.magnet_email_queue. Week 2 (band-specific)
// + Week 3-7 (band-agnostic). No quiz_completions row needed; first name comes
// from the queue row. Band-agnostic positions are deduped per recipient; Weeks
// 4-7 are chained (each send enqueues the next).
async function drainMagnetQueue(): Promise<MagnetResult> {
  const result: MagnetResult = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const nowIso = new Date().toISOString();
  // Tracks (email|position) for band-agnostic emails already handled in THIS
  // run, so two band rows due in the same batch don't both send.
  const sentAgnostic = new Set<string>();
  const rows = await supabaseQuery(
    `magnet_email_queue?status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}&${dueFilter(nowIso)}&order=${MAGNET_DRAIN_ORDER}&limit=${QUEUE_BATCH}`,
  );
  if (!Array.isArray(rows)) {
    console.error('drainMagnetQueue: unexpected query result', JSON.stringify(rows));
    result.read_failed = true;
    return result;
  }
  console.log(`drainMagnetQueue: found ${rows.length} due rows`);
  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    result.processed++;
    // Set once Resend has accepted this row's email. A throw after that point
    // (chaining the next week) must not put the row back up for a resend.
    let accepted = false;
    try {
      const firstName = row.first_name || 'friend';
      const band: 'sprouts' | 'seedlings' = row.band === 'seedlings' ? 'seedlings' : 'sprouts';
      const pos = row.sequence_position;
      const email = String(row.recipient_email);

      // 2026-11-12 (area 5 F5): the homeschool list AND the global opt-out (unsubscribe from
      // everything, hard bounce or complaint) are checked at send time, as the buyer and
      // Chapter 1 drains do (#660). 2026-11-17 (area 8 U3, "Let them back in"): one check,
      // by the queue time rule in sendBlocked, so a family who left and signed up for the
      // free week again gets this week's emails; their Friday letters stay off. Keep
      // "unsubscribed" in the message: a later return looks for it.
      if (await sendBlocked(email, 'homeschool', row.created_at)) {
        await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'recipient unsubscribed (homeschool or global), or bounced',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // 2026-11-24 (punch #473, founder tap 2026-11-23 "One band, then the other"): free-week order.
      // A both-band family's second band waits until the first band's free week is done, then runs
      // its note, Lessons 1-5, Day 7 and Day 10 in order with the same day gaps; within a band a step
      // never goes before an earlier one (_shared/free-week-order.ts). Checked before the band
      // spacing and before sendEmail claims the day, so a held row never takes today's one email.
      // An unreadable answer throws (fail closed): the catch below keeps the row pending and retries it.
      if (isFreeWeekOrderStep(pos)) {
        const family = rowsOrThrow(
          await supabaseQuery(
            `magnet_email_queue?recipient_email=eq.${encodeURIComponent(email)}&sequence_position=in.(${FREE_WEEK_ORDER_POSITIONS.join(',')})&select=id,band,sequence_position,status,scheduled_for,sent_at`,
          ),
          'free-week order check',
        );
        const plan = planFreeWeekStep(row, family, new Date());
        if (!plan.send) {
          const held = await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({ scheduled_for: plan.until.toISOString(), updated_at: new Date().toISOString() }),
          });
          if (!held.ok) console.error(`drainMagnetQueue: could not hold ${row.id} to ${plan.until.toISOString()} (${held.status}); it is read again next run`);
          console.log(`drainMagnetQueue: ${band} position ${pos} held to ${plan.until.toISOString()} (${plan.reason})`);
          continue;
        }
      }

      // Both-band spacing (see BAND_SPACED_POSITIONS): if the other band's copy of this
      // step went out in the last 2 days, wait until 2 days after it. The row stays
      // pending with a later scheduled_for, so a later tick sends it.
      if (BAND_SPACED_POSITIONS.has(pos)) {
        const otherBand = band === 'sprouts' ? 'seedlings' : 'sprouts';
        const sinceIso = new Date(Date.now() - BAND_SPACING_MS).toISOString();
        const sibling = await supabaseQuery(
          `magnet_email_queue?recipient_email=eq.${encodeURIComponent(email)}&band=eq.${otherBand}&sequence_position=eq.${pos}&status=eq.sent&sent_at=gte.${encodeURIComponent(sinceIso)}&select=sent_at&order=sent_at.desc&limit=1`,
        );
        const siblingSentAt = Array.isArray(sibling) && sibling[0]?.sent_at ? Date.parse(String(sibling[0].sent_at)) : NaN;
        if (Number.isFinite(siblingSentAt)) {
          const later = new Date(siblingSentAt + BAND_SPACING_MS).toISOString();
          await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({ scheduled_for: later, updated_at: new Date().toISOString() }),
          });
          console.log(`drainMagnetQueue: ${band} position ${pos} spaced to ${later} (other band sent ${sibling[0].sent_at})`);
          continue;
        }
      }

      // Band-agnostic dedup: a both-band family should get positions 3-7 once.
      // Check the in-run set first, then whether a sibling row already sent.
      const dedupeKey = `${email.toLowerCase()}|${pos}`;
      if (MAGNET_BAND_AGNOSTIC.has(pos)) {
        let already = sentAgnostic.has(dedupeKey);
        if (!already) {
          const prior = await supabaseQuery(
            `magnet_email_queue?recipient_email=eq.${encodeURIComponent(email)}&sequence_position=eq.${pos}&status=eq.sent&select=id&limit=1`,
          );
          already = Array.isArray(prior) && prior.length > 0;
        }
        if (already) {
          await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'cancelled',
              error_message: 'deduped: band-agnostic email already sent to this recipient',
              updated_at: new Date().toISOString(),
            }),
          });
          continue;
        }
      }

      let built: { subject: string; html: string };
      let emailKey: string;
      // 2026-12-06 (Lane 1): the next-morning note and the five lessons each end with ONE next-step P.S.
      // (_shared/free-week-lessons.ts). The email still goes to a family who owns the band; only the P.S. is
      // left off for them. If the owner check cannot be read, the P.S. is left off too: the lesson must not
      // fail or retry because of an offer line.
      let showPs = false;
      if (pos === 1 || isFreeWeekLessonPosition(pos)) showPs = !(await ownsBandOrOnlineYear(email, band).catch((e) => {
        console.error('drainMagnetQueue: owner check failed, P.S. left off', String(e));
        return true;
      }));
      const lesson = buildFreeWeekLessonForPosition(pos, row.first_name, band, { nowMs: Date.now(), showPs });
      if (lesson) {
        // 2026-11-19 (founder-approved): daily Lessons 1-5 on Days 2-6, positions 11-15.
        // Sent to owners too: free lessons, not a sale (no ownsBand skip, unlike 8); since 2026-12-06 without the P.S.
        built = { subject: lesson.subject, html: lesson.html };
        emailKey = lesson.emailKey;
      } else if (pos === 1) {
        // 2026-10-14 (#352): the next-morning nudge, about 18 hours after the free week.
        built = buildFreeWeekNextMorningEmail(row.first_name, band, showPs ? freeWeekNextMorningPs(band, Date.now()) : null);
        emailKey = `magnet_nextmorning_${band}`;
      } else if (pos === 2) {
        // Position 2 used to deliver the free Week 2 downloads. Retired 2026-08-27
        // when the lead magnet dropped to ONE free week; the slot then carried the
        // paid Starter Unit offer. 2026-09-24, founder decision: that offer drew 15
        // openers and ZERO clicks, while free-week delivery emails draw ~58% click
        // to open, so the slot now carries a short personal check-in from Camila
        // that asks for a reply. Same number of emails, one better one. New key so
        // the dashboard never merges it with the old offer's numbers.
        // 2026-11-16 to 2026-12-14 A/B: half got the 9/24 copy (A), half the one-word-reply version (B).
        // Ended 2026-12-14 (Camila: "Yes, end the Day 7 test and keep A"): A 81 sent, 25 opened, 1 clicked,
        // 1 replied; B 80 sent, 18 opened, 0 clicked, 0 replied. Every family now gets A, under its own key.
        built = buildFreeWeekCheckinEmail(row.first_name, band);
        emailKey = `magnet_checkin_${band}`;
      } else if (pos === 8) {
        // 2026-10-14 (founder-approved by inbox proof): the Day-10 Starter note, three days
        // after the check-in. Never to a family who already owns that band.
        // 2026-12-12: an Online Year family has all 36 weeks, so no $39 offer for nine of them either.
        if (await ownsBandOrOnlineYear(email, band)) {
          await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'cancelled',
              error_message: `skipped: recipient already owns ${band}`,
              updated_at: new Date().toISOString(),
            }),
          });
          continue;
        }
        // 2026-12-12: one plan email for everyone, replacing both arms of the 12/5 A/B (each arm near zero clicks).
        // 2026-12-28: a family with no email click to this band's Week 1 page gets its link instead of the $39 button.
        // If the click record cannot be read, the usual plan email goes: a missing stat must not hold or fail a send.
        const openedWeek1 = await clickedWeek1(email, band).catch((e) => {
          console.error('drainMagnetQueue: Week 1 click check failed, sending the plan email', String(e));
          return true;
        });
        built = openedWeek1
          ? buildFreeWeekPlanEmail(row.first_name, band, Date.now())
          : buildFreeWeekOpenWeek1Email(row.first_name, band, Date.now());
        emailKey = openedWeek1 ? `magnet_starter_v3_${band}` : freeWeekOpenWeek1EmailKey(band);
      } else if (pos === FREE_WEEK_START_WEEK_POSITION) {
        // 2026-12-16 (Lane 1, founder "Build it + test-send"): the Day 30 "start week" note (position 16). 6 of the 7
        // purchases free-week families ever made came 36 to 118 days after sign-up, so one note meets them at a natural
        // start. Skipped (cancelled, never retried) for: a family who owns this band or has its Online Year; anyone with
        // a paid order of anything (not our own test orders); and, around the Jan 3 fresh-start email, the Nov + Dec 2026
        // families that email is for. An unreadable check throws (fail closed): the row stays pending and retries.
        let skip: string | null = null;
        if (await ownsBandOrOnlineYear(email, band)) skip = `recipient already owns ${band}`;
        else if (await hasPaidOrder(email)) skip = 'recipient has a paid order';
        else if (freshStart2027WindowOpen(Date.now()) && await inFreshStart2027Cohort(email)) {
          skip = 'Nov/Dec 2026 family, gets the Jan 3 fresh-start email instead';
        }
        if (skip) {
          await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'cancelled',
              error_message: `skipped: ${skip}`,
              updated_at: new Date().toISOString(),
            }),
          });
          continue;
        }
        built = buildFreeWeekStartWeekEmail(row.first_name, band, Date.now());
        emailKey = freeWeekStartWeekEmailKey(band);
      } else if (pos === 3) {
        built = buildMagnetWeek3FacebookEmail(firstName);
        emailKey = MAGNET_KEY_BY_POS[3];
      } else if (pos === 4) {
        built = buildMagnetWeek4Email(firstName);
        emailKey = MAGNET_KEY_BY_POS[4];
      } else if (pos === 5) {
        built = buildMagnetWeek5Email(firstName);
        emailKey = MAGNET_KEY_BY_POS[5];
      } else if (pos === 6) {
        built = buildMagnetWeek6Email(firstName);
        emailKey = MAGNET_KEY_BY_POS[6];
      } else if (pos === 7) {
        built = buildMagnetWeek7Email(firstName);
        emailKey = MAGNET_KEY_BY_POS[7];
      } else {
        await supabaseQuery(`magnet_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', error_message: `Unknown sequence_position ${pos}`, updated_at: new Date().toISOString() }),
        });
        result.failed++;
        continue;
      }

      sendAttempted = true;
      const send = await sendEmail(
        email,
        built.subject,
        built.html,
        'homeschool',
        engagementTags('homeschool', emailKey),
        dripIdempotencyKey('magnet_email_queue', row.id, row.retry_count),
        { table: 'magnet_email_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        accepted = true;
        await markSent('magnet_email_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
        if (MAGNET_BAND_AGNOSTIC.has(pos)) sentAgnostic.add(dedupeKey);
        // Chain the next follow-up (Weeks 4-7) at +7 days.
        const nextPos = MAGNET_CHAIN_NEXT[pos];
        if (nextPos) await enqueueNextMagnet(row, nextPos);
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('magnet_email_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }
      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainMagnetQueue: row ${row.id} threw:`, message);
      if (accepted) {
        await captureException(err, { function: 'nurture-emails', table: 'magnet_email_queue', id: row.id, stage: 'after-send' });
        continue;
      }
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: magnet_email_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('magnet_email_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }
  return result;
}

// July 2026 launch sequence: drains public.launch_email_queue. No bands, no
// chaining, no cross-row dedup (the unique (recipient_email, sequence_position)
// constraint guarantees one row per email per recipient); each row is simply
// sent when due. Homeschool list rules apply: per-list voluntary opt-outs are
// honored here, and global unsubscribes/bounces are handled upstream by the
// cancel_queued_emails_on_unsubscribe trigger (extended to this table in
// migration 20260702190000).
//
// ALL launch positions are PURCHASE-SUPPRESSED: a recipient with any order
// that is not cancelled/refunded already preordered, so every remaining
// launch email (vision arc included; a buyer should not get "the doors are
// about to open") is cancelled instead of sent. Two layers: the
// cancel_launch_emails_on_order trigger fires at purchase time (migration
// 20260703093000), and this drain-time check catches anything that slips
// between trigger and send. Before PR #227's migration creates
// public.orders, the query errors and this returns false, which is correct:
// nobody can have preordered yet.

// True if this recipient has a live (not cancelled/refunded) order.
// ilike is used for case-insensitivity; _ and % are LIKE wildcards, so they
// are escaped to make this literal equality (jane_doe must not match janeadoe).
// Day-10 Starter note (magnet position 8): skip a family who already owns that band, so
// nobody is offered the Starter they just bought. Paid orders of the band's Starter Unit or
// printed set (or the both-bands set). 2026-12-12: the Sprouts Complete Kit too (the founding families hold that year).
// Exact, case-insensitive match on the address.
const BAND_OWNER_KEYS: Record<'sprouts' | 'seedlings', string[]> = {
  sprouts: ['sprouts_starter_unit', 'sprouts_print_set', 'both_bands_print_set', 'sprouts_kit'],
  seedlings: ['seedlings_starter_unit', 'seedlings_print_set', 'both_bands_print_set'],
};

async function ownsBand(email: string, band: 'sprouts' | 'seedlings'): Promise<boolean> {
  const literal = escapeLikePattern(email);
  const rows = rowsOrThrow(
    await supabaseQuery(
      `orders?customer_email=ilike.${encodeURIComponent(literal)}&payment_status=eq.paid&lookup_key=in.(${BAND_OWNER_KEYS[band].join(',')})&select=id&limit=1`,
    ),
    `owner check (${band})`,
  );
  if (rows.length > 0) return true;
  // 2026-12-22: a Mothers Club family was GIVEN that band's Starter (/mothers-club, no order), so never offer it to her.
  const gifts = rowsOrThrow(
    await supabaseQuery(
      `starter_deliveries?email=ilike.${encodeURIComponent(literal)}&band=eq.${band}&stripe_checkout_session_id=like.gift_club_*&select=id&limit=1`,
    ),
    `club gift check (${band})`,
  );
  return gifts.length > 0;
}

// 2026-12-06 (Lane 1): a family who owns the band for the free-week P.S. rule: a paid Starter or printed set
// (ownsBand), or an Online Year license in that band, live or ended (they have seen the offer from inside).
async function ownsBandOrOnlineYear(email: string, band: 'sprouts' | 'seedlings'): Promise<boolean> {
  if (await ownsBand(email, band)) return true;
  const parents = rowsOrThrow(
    await supabaseQuery(`online_year_parents?email=ilike.${encodeURIComponent(escapeLikePattern(email))}&select=id&limit=5`),
    'online year parent check',
  );
  if (parents.length === 0) return false;
  const ids = parents.map((p: { id: string }) => p.id).join(',');
  const lic = rowsOrThrow(
    await supabaseQuery(`online_year_licenses?parent_id=in.(${ids})&band=eq.${band}&select=id&limit=1`),
    'online year license check',
  );
  return lic.length > 0;
}

// 2026-12-28 (Day 10 note): has this address ever clicked through to the band's Week 1 page from one of our emails?
// Visits that start on the website carry no address, so "no" means "no email click", not "never saw it".
async function clickedWeek1(email: string, band: 'sprouts' | 'seedlings'): Promise<boolean> {
  const rows = rowsOrThrow(
    await supabaseQuery(
      `email_events?recipient=ilike.${encodeURIComponent(escapeLikePattern(email))}&event_type=eq.clicked` +
        `&clicked_url=ilike.*/freebies/${band}-week-1*&select=id&limit=1`,
    ),
    `Week 1 click check (${band})`,
  );
  return rows.length > 0;
}

// 2026-12-16 (Day 30 note): any paid order of anything, our own test orders left out (orders.is_internal, one rule
// since 2026-11-30). A refunded order still reads payment_status 'paid' here, which only ever skips an email.
async function hasPaidOrder(email: string): Promise<boolean> {
  const rows = rowsOrThrow(
    await supabaseQuery(
      `orders?customer_email=ilike.${encodeURIComponent(escapeLikePattern(email))}&payment_status=eq.paid&is_internal=not.is.true&select=id&limit=1`,
    ),
    'paid order check',
  );
  return rows.length > 0;
}

// 2026-12-16 (Day 30 note): in the January fresh-start Broadcast's cohort, the same rule as broadcast_audience's `fresh`
// CTE: any free-week row created Nov 1 to Dec 31 2026, Central (FRESHSTART_2027 in _shared/free-week-lessons.ts).
async function inFreshStart2027Cohort(email: string): Promise<boolean> {
  const rows = rowsOrThrow(
    await supabaseQuery(
      `magnet_email_queue?recipient_email=ilike.${encodeURIComponent(escapeLikePattern(email))}` +
        `&created_at=gte.${encodeURIComponent(FRESHSTART_2027.cohortFromIso)}&created_at=lt.${encodeURIComponent(FRESHSTART_2027.cohortToIso)}&select=id&limit=1`,
    ),
    'fresh-start cohort check',
  );
  return rows.length > 0;
}

async function hasPreordered(email: string): Promise<boolean> {
  const literal = escapeLikePattern(email);
  const rows = rowsOrThrow(
    await supabaseQuery(
      `orders?customer_email=ilike.${encodeURIComponent(literal)}&status=not.in.(cancelled,refunded)&select=id&limit=1`,
    ),
    'order check',
  );
  return rows.length > 0;
}

// ── Founding-window check (copy variant for the retired positions 13-17) ──
// Reads the SAME latch-aware gate the checkout enforces (founding_gate RPC,
// migration 20260717170000): net founding units SUM(quantity) vs
// products.founding_qty_limit, plus the one-way founding_closed_at latch, so
// email copy can never drift from billing and can never flip back to founding
// after a refund. POST because the RPC is volatile (it stamps the latch the
// first time the cap is reached). While open, conversion copy carries the
// $249 founding offer; once closed, the copy drops "founding" entirely and
// quotes $349 flat. Computed at most once per drain run. Fails toward TRUE
// (founding copy) so a transient query error during the founding window
// cannot prematurely flip the list to retail copy; create-checkout
// independently enforces the real price either way.
const FOUNDING_GATE_SKU = 'sprouts_kit';

async function foundingWindowOpen(): Promise<boolean> {
  try {
    const products = await supabaseQuery(
      `products?sku=eq.${FOUNDING_GATE_SKU}&select=id&limit=1`,
    );
    if (!Array.isArray(products) || products.length === 0) return true;
    const res = await pgrstFetch(`${SUPABASE_URL}/rest/v1/rpc/founding_gate`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_product_id: products[0].id }),
    });
    if (!res.ok) return true;
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row || typeof row.closed !== 'boolean') return true;
    return !row.closed;
  } catch (err) {
    console.error('foundingWindowOpen check failed; defaulting to founding copy:', String(err));
    return true;
  }
}

async function drainLaunchQueue(): Promise<QueueResult> {
  const result: QueueResult = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const nowIso = new Date().toISOString();
  const rows = await supabaseQuery(
    `launch_email_queue?status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}&${dueFilter(nowIso)}&order=scheduled_for.asc&limit=${LAUNCH_QUEUE_BATCH}`,
  );
  if (!Array.isArray(rows)) {
    console.error('drainLaunchQueue: unexpected query result', JSON.stringify(rows));
    result.read_failed = true;
    return result;
  }
  if (rows.length > 0) console.log(`drainLaunchQueue: found ${rows.length} due rows`);
  // One founding-gate check per run, only when a row whose builder reads
  // `founding` is due (the retired 13-17). founding_gate is a volatile RPC that
  // stamps the one-way founding_closed_at latch, so it is not called for nothing.
  let founding = true;
  if (rows.some((r: any) => FOUNDING_AWARE_POSITIONS.has(r.sequence_position))) {
    founding = await foundingWindowOpen();
    if (!founding) console.log('drainLaunchQueue: founding window CLOSED, using retail copy');
  }
  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    result.processed++;
    try {
      const email = String(row.recipient_email);
      const firstName = row.first_name || 'friend';
      const pos = row.sequence_position;

      if (await isUnsubscribed(email, 'homeschool')) {
        await supabaseQuery(`launch_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'recipient unsubscribed (homeschool)',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // The whole launch sequence stops the moment a family preorders.
      if (await hasPreordered(email)) {
        await supabaseQuery(`launch_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'suppressed: recipient already preordered',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // Email 7's Reserve button points at the founders-price page, which
      // disables itself unless the URL carries a signed `?t=` token. Sign it
      // per recipient; every other position ignores this argument. Position 18
      // is the Email 7 make-good resend and carries the same button, so it is
      // signed with the same 'launch_7' source: a reservation captured from
      // either send is the same founder from the same campaign, and
      // founders_interest.source stays comparable across the two.
      const foundersUrl =
        pos === 7 || pos === EMAIL_7_RESEND_POSITION
          ? await foundersFormUrl(email, firstName, 'launch_7')
          : undefined;

      // Position 18 runs a subject-line split test. The arm is derived from the
      // address, not from a counter or a random draw, so a retry after a send
      // failure cannot move someone between arms and skew the read.
      const variant = variantForEmail(email);

      // Band (migration 20260924210000): Seedlings free-week signups get the
      // Seedlings variant of 8-12 and 19-21. The drain query selects every column,
      // so row.band arrives once the migration is applied; before that it is
      // undefined and buildLaunchEmail treats it as Sprouts, exactly as today.
      const built = buildLaunchEmail(pos, firstName, founding, foundersUrl, variant, row.band);
      if (!built) {
        await supabaseQuery(`launch_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'failed',
            error_message: `Unknown sequence_position ${pos}`,
            updated_at: new Date().toISOString(),
          }),
        });
        result.failed++;
        continue;
      }

      // Position 18 is tagged launch_7_resend_<arm>, not launch_18, so the
      // make-good's opens and clicks are measurable against launch_7's own
      // numbers in email_events instead of hiding behind a position number
      // nothing else uses, and so the two subject lines can be scored against
      // each other. Resend tag values allow [A-Za-z0-9_-] only.
      const emailKey =
        pos === EMAIL_7_RESEND_POSITION
          ? `launch_7_resend_${variant}`
          : `launch_${pos}`;
      sendAttempted = true;
      const send = await sendEmail(
        email,
        built.subject,
        built.html,
        'homeschool',
        engagementTags('launch_2026', emailKey),
        dripIdempotencyKey('launch_email_queue', row.id, row.retry_count),
        { table: 'launch_email_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        await markSent('launch_email_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('launch_email_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }
      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainLaunchQueue: row ${row.id} threw:`, message);
      // Thrown before or during the send (network, a gateway error on a lookup):
      // no response from Resend, so it is treated as transient.
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: launch_email_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('launch_email_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }
  return result;
}

// ── Buyer nurture (public.buyer_email_queue) ──────────────────────────────
// The other half of the launch queue's purchase suppression. When a family
// preorders, every pending launch row for them is cancelled, which before this
// left them with one confirmation email and roughly fourteen weeks of silence
// until the kit shipped. Six emails now carry them across that wait.
//
// Rows are keyed by ORDER, not by email, so a family who buys twice gets one
// sequence per order rather than losing the second to a unique-email conflict.
//
// Two independent guards, because the cost of getting this wrong is emailing
// someone about a kit they cancelled:
//   1. trg_cancel_buyer_sequence cancels pending rows the moment an order
//      turns cancelled or refunded
//   2. the order's CURRENT status is re-read here at send time, embedded in
//      the same query, in case a status changed without the trigger firing
//      (a direct SQL update, a restore from backup)
// Opt-outs are also re-read at send time: the postpurchase list, and a global
// unsubscribe/bounce on waitlist_signups (founder 2026-10-18, punch #180). The
// global check has to live here because cancel_queued_emails_on_unsubscribe
// does not touch this table, and a family who unsubscribed BEFORE buying has
// no pending rows for that trigger to cancel anyway.
const BUYER_QUEUE_BATCH = 100;

async function drainBuyerQueue(): Promise<QueueResult> {
  const result: QueueResult = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const nowIso = new Date().toISOString();
  const rows = await supabaseQuery(
    `buyer_email_queue?select=id,order_id,recipient_email,first_name,sequence_position,retry_count,first_failed_at,orders(status)` +
      `&status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}&${dueFilter(nowIso)}` +
      `&order=scheduled_for.asc&limit=${BUYER_QUEUE_BATCH}`,
  );
  if (!Array.isArray(rows)) {
    console.error('drainBuyerQueue: unexpected query result', JSON.stringify(rows));
    result.read_failed = true;
    return result;
  }
  if (rows.length > 0) console.log(`drainBuyerQueue: found ${rows.length} due rows`);

  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) {
      console.log('nurture-emails: run budget reached, remaining rows left pending for next tick');
      break;
    }
    result.processed++;
    try {
      const email = String(row.recipient_email);
      const firstName = row.first_name || 'friend';
      const pos = row.sequence_position;
      const orderStatus = row.orders?.status;

      if (orderStatus === 'cancelled' || orderStatus === 'refunded') {
        await supabaseQuery(`buyer_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: `order ${orderStatus}`,
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // Buyer emails have their own list (postpurchase, 2026-09-03) so a
      // homeschool-preview opt-out does not silence a paying buyer's updates.
      if (await isUnsubscribed(email, 'postpurchase')) {
        await supabaseQuery(`buyer_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'recipient unsubscribed (postpurchase)',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      // A list-level opt-out is honoured only for that list (rule 2026-09-17),
      // but a GLOBAL unsubscribe or bounce stops buyer emails too.
      if (await isGloballyUnsubscribed(email)) {
        await supabaseQuery(`buyer_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'cancelled',
            error_message: 'recipient unsubscribed or bounced (global)',
            updated_at: new Date().toISOString(),
          }),
        });
        continue;
      }

      const built = buildBuyerEmail(pos, firstName);
      if (!built) {
        await supabaseQuery(`buyer_email_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'failed',
            error_message: `Unknown buyer sequence_position ${pos}`,
            updated_at: new Date().toISOString(),
          }),
        });
        result.failed++;
        continue;
      }

      sendAttempted = true;
      const send = await sendEmail(
        email,
        built.subject,
        built.html,
        'postpurchase',
        engagementTags('buyer_2026', `buyer_${pos}`),
        dripIdempotencyKey('buyer_email_queue', row.id, row.retry_count),
        { table: 'buyer_email_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        await markSent('buyer_email_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('buyer_email_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }
      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainBuyerQueue: row ${row.id} threw:`, message);
      // Thrown before or during the send (network, a gateway error on a lookup):
      // no response from Resend, so it is treated as transient.
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: buyer_email_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('buyer_email_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }
  return result;
}

// ── Founding Family check-ins (public.founding_family_queue) ─────────────────
// Personal notes from Camila to every Starter Unit and printed-set buyer (founder
// spec 2026-10-08, migration 20261008230000). Three gates before any send:
//   1. founding_family_settings.sending_enabled: off until the founder approves
//      the copy. While off, nothing here runs at all.
//   2. the order is re-read: cancelled/refunded, or a payment marked internal
//      (a test order), cancels the row.
//   3. the postpurchase opt-out and a global unsubscribe/bounce on
//      waitlist_signups both cancel it.
// Replies do NOT stop the sequence (founder 2026-10-08: every family gets every
// check-in). The inbox scan only lists who replied so Camila can answer them.
const FF_BATCH = 50;

async function drainFoundingFamilyQueue(): Promise<QueueResult & { enabled?: boolean }> {
  const result: QueueResult & { enabled?: boolean } = { processed: 0, sent: 0, failed: 0, retrying: 0 };
  const settings = await supabaseQuery('founding_family_settings?select=sending_enabled,group_invite_open&limit=1');
  if (!Array.isArray(settings)) {
    // NEW-3: an unreadable settings row used to read as "sending off".
    console.error('drainFoundingFamilyQueue: settings read failed', JSON.stringify(settings));
    result.read_failed = true;
    return result;
  }
  const cfg = settings[0] ?? null;
  result.enabled = cfg?.sending_enabled === true;
  if (!result.enabled) return result;

  const nowIso = new Date().toISOString();
  const rows = await supabaseQuery(
    `founding_family_queue?select=id,order_id,recipient_email,first_name,band,step,cohort,retry_count,first_failed_at,orders(status,raw,created_at)` +
      `&status=eq.pending&scheduled_for=lte.${encodeURIComponent(nowIso)}&${dueFilter(nowIso)}` +
      `&order=scheduled_for.asc&limit=${FF_BATCH}`,
  );
  if (!Array.isArray(rows)) {
    console.error('drainFoundingFamilyQueue: unexpected query result', JSON.stringify(rows));
    result.read_failed = true;
    return result;
  }

  const cancel = async (id: string, why: string) => {
    await supabaseQuery(`founding_family_queue?id=eq.${id}&status=eq.pending`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled', error_message: why, updated_at: new Date().toISOString() }),
    });
  };

  for (const row of rows) {
    // 2026-11-18 (area 6 NEW-1): a failure before the send keeps this row's Idempotency-Key;
    // a throw after Resend accepted it is not a failure at all.
    let sendAttempted = false;
    let sendAccepted = false;
    if (budgetExhausted()) break;
    result.processed++;
    try {
      const email = String(row.recipient_email);
      const orderStatus = row.orders?.status;
      if (orderStatus === 'cancelled' || orderStatus === 'refunded') {
        await cancel(row.id, `order ${orderStatus}`);
        continue;
      }
      // 2026-11-16 (area 6 N2): both checks below fail CLOSED. An unreadable answer
      // used to read as "not a test order" / "not unsubscribed" and send; now it throws,
      // the catch below records a transient failure, and the row is retried later.
      const pi = row.orders?.raw?.payment_intent;
      if (pi) {
        const internal = rowsOrThrow(
          await supabaseQuery(
            `payments?stripe_payment_intent_id=eq.${encodeURIComponent(String(pi))}&is_internal=eq.true&select=id&limit=1`,
          ),
          'internal order check',
        );
        if (internal.length > 0) {
          await cancel(row.id, 'internal/test order');
          continue;
        }
      }
      if (await isUnsubscribed(email, 'postpurchase')) {
        await cancel(row.id, 'recipient unsubscribed (postpurchase)');
        continue;
      }
      if (await isGloballyUnsubscribed(email)) {
        await cancel(row.id, 'recipient unsubscribed or bounced (global)');
        continue;
      }

      const built = buildFoundingFamilyEmail(row.step as FoundingFamilyStep, {
        firstName: row.first_name,
        band: row.band,
        groupInviteOpen: cfg?.group_invite_open !== false,
        early: row.cohort === 'early',
        startedMonth: row.orders?.created_at
          ? new Date(row.orders.created_at).toLocaleString('en-US', { month: 'long', timeZone: 'America/Chicago' })
          : undefined,
      });
      if (!built) {
        await supabaseQuery(`founding_family_queue?id=eq.${row.id}&status=eq.pending`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', error_message: `unknown step ${row.step}`, updated_at: new Date().toISOString() }),
        });
        result.failed++;
        continue;
      }

      sendAttempted = true;
      const send = await sendEmail(
        email,
        built.subject,
        built.html,
        'postpurchase',
        engagementTags('founding_family_2026', `ff_${row.step}`),
        dripIdempotencyKey('founding_family_queue', row.id, row.retry_count),
        { table: 'founding_family_queue', id: row.id },
      );
      if (send.ok) {
        sendAccepted = true;
        await markSent('founding_family_queue', row.id, {
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        result.sent++;
      } else if (!send.inFlight && !send.deferred) {
        await recordSendFailure('founding_family_queue', row, { status: send.status, name: send.name, message: send.error }, result);
      }
      await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`drainFoundingFamilyQueue: row ${row.id} threw:`, message);
      if (sendAccepted) {
        // Resend took it; the row is sent (or still pending under the SAME key, which Resend refuses to send twice).
        console.warn(`nurture-emails: founding_family_queue ${row.id} threw after Resend accepted it; not recorded as a failure`);
        continue;
      }
      await recordSendFailure('founding_family_queue', row, { status: null, message, beforeSend: !sendAttempted }, result);
    }
  }
  return result;
}

// ── Founder alert for emails that gave up after 24 hours of retries ─────────
// founding_family_queue joined 2026-11-19 (audit area 6 N9): it uses the same backoff
// and 24 h give-up (recordSendFailure) and carries gave_up_at / founder_alerted_at, but
// was missing here, so a Founding Family give-up waited for the next morning's digest.
const BACKOFF_QUEUES = ['buyer_email_queue', 'nurture_email_queue', 'magnet_email_queue', 'launch_email_queue', 'followup_email_queue', 'founding_family_queue'] as const;
/** The step column per queue: founding_family_queue calls it `step`, the rest `sequence_position`. */
const POSITION_COLUMN: Record<typeof BACKOFF_QUEUES[number], 'sequence_position' | 'step'> = {
  buyer_email_queue: 'sequence_position',
  nurture_email_queue: 'sequence_position',
  magnet_email_queue: 'sequence_position',
  launch_email_queue: 'sequence_position',
  followup_email_queue: 'sequence_position',
  founding_family_queue: 'step',
};
const GIVE_UP_ALERT_EVERY_MS = 60 * 60 * 1000;
const GIVE_UP_LIST_PER_QUEUE = 10;

function totalFromContentRange(header: string | null): number | null {
  const m = header?.match(/\/(\d+)$/);
  return m ? Number(m[1]) : null;
}

// One summary email for every row that gave up and has not been reported.
// Rows are stamped founder_alerted_at only after Resend accepted the alert, so
// a failed alert is retried next run; and at most one alert goes out an hour,
// so a long outage produces one email an hour rather than one per row.
async function alertFounderOfGiveUps(): Promise<{ alerted: number; held?: string }> {
  const snapshot = new Date();
  const snapIso = encodeURIComponent(snapshot.toISOString());
  const recentIso = encodeURIComponent(new Date(snapshot.getTime() - GIVE_UP_ALERT_EVERY_MS).toISOString());
  const unreported = `status=eq.failed&gave_up_at=not.is.null&gave_up_at=lte.${snapIso}&founder_alerted_at=is.null`;

  const sections: string[] = [];
  let total = 0;
  for (const table of BACKOFF_QUEUES) {
    const pos = POSITION_COLUMN[table];
    const res = await pgrstFetch(
      `${SUPABASE_URL}/rest/v1/${table}?${unreported}&select=id,recipient_email,${pos},error_message,gave_up_at` +
        `&order=gave_up_at.asc&limit=${GIVE_UP_LIST_PER_QUEUE}`,
      {
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY!,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          Prefer: 'count=exact',
        },
      },
    );
    if (!res.ok) {
      await res.body?.cancel();
      return { alerted: 0, held: `${table} read failed (${res.status})` };
    }
    const rows = await res.json().catch(() => []) as Array<{ recipient_email: string; sequence_position?: number; step?: number; error_message: string | null }>;
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const count = totalFromContentRange(res.headers.get('content-range')) ?? rows.length;
    total += count;
    sections.push(
      `${table}: ${count}\n` +
        rows.map((r) => `  - ${r.recipient_email}, ${pos === 'step' ? 'step' : 'position'} ${r[pos]}: ${(r.error_message ?? '').slice(0, 160)}`).join('\n') +
        (count > rows.length ? `\n  (and ${count - rows.length} more)` : ''),
    );
  }
  if (total === 0) return { alerted: 0 };

  for (const table of BACKOFF_QUEUES) {
    const recent = await supabaseQuery(`${table}?founder_alerted_at=gte.${recentIso}&select=id&limit=1`);
    if (Array.isArray(recent) && recent.length > 0) return { alerted: 0, held: 'an alert already went out this hour' };
  }

  const subject = `${total} queued email${total === 1 ? '' : 's'} gave up after 24 hours of retries`;
  const text =
    `${total} queued email${total === 1 ? ' was' : 's were'} retried for 24 hours and never went through, so ` +
    `${total === 1 ? 'it is' : 'they are'} now marked failed and will not send on ${total === 1 ? 'its' : 'their'} own.\n\n` +
    `The usual cause is Resend refusing sends for the whole day (rate limit or daily quota). ` +
    `Check the Resend dashboard first.\n\n` +
    sections.join('\n\n') +
    `\n\nTo send them after all, set status back to pending and clear first_failed_at, next_attempt_at, ` +
    `gave_up_at and founder_alerted_at on those rows. Claude can do that for you.\n\n` +
    `You get this email once for each email that gave up.`;

  const sent = await alertFounder(subject, text, 'nurture-emails');
  if (!sent) return { alerted: 0, held: 'alert email failed; will retry next run' };

  for (const table of BACKOFF_QUEUES) {
    const res = await supabaseQuery(`${table}?${unreported}`, {
      method: 'PATCH',
      body: JSON.stringify({ founder_alerted_at: snapshot.toISOString() }),
    });
    if (!res.ok) console.error(`nurture-emails: alert sent but could not stamp founder_alerted_at on ${table} (${res.status})`);
  }
  return { alerted: total };
}

// NEW-3: re-read each failed queue once (a few seconds later); if it still fails,
// email the founder, at most once per UTC clock hour (Resend drops a repeated
// Idempotency-Key, and a 409 for the same key means this hour's alert already went).
// Never throws into the run.
async function alertReadFailures(failed: string[]): Promise<{ still_failing: string[]; alerted: boolean; held?: string }> {
  const still: string[] = [];
  for (const d of failed) {
    const table = DRAIN_TABLES[d];
    if (!table) {
      still.push(d);
      continue;
    }
    try {
      const rows = await supabaseQuery(`${table}?select=id&limit=1`);
      if (!Array.isArray(rows)) still.push(d);
    } catch {
      still.push(d);
    }
  }
  if (!still.length) return { still_failing: [], alerted: false, held: 'second read worked' };
  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) return { still_failing: still, alerted: false, held: 'no RESEND_API_KEY' };
  const alert = readFailureAlert(still, new Date());
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': alert.idempotencyKey },
    body: JSON.stringify({
      from: Deno.env.get('FROM_EMAIL') ?? 'The Eden Institute <hello@edeninstitute.health>',
      to: Deno.env.get('FOUNDER_EMAIL') ?? 'hello@edeninstitute.health',
      subject: alert.subject,
      text: alert.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  await res.body?.cancel();
  if (res.status === 409) return { still_failing: still, alerted: false, held: 'already alerted this hour' };
  if (!res.ok) return { still_failing: still, alerted: false, held: `resend ${res.status}` };
  return { still_failing: still, alerted: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Internal cron worker: only the service role (via the Vercel cron) may invoke.
  if (!isServiceRoleRequest(req)) return serviceRoleRequired(corsHeaders);

  try {
    if (!RESEND_API_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('Missing env vars');
      return new Response(
        JSON.stringify({ error: 'Server configuration error' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    runDeadline = Date.now() + RUN_BUDGET_MS;
    // Small transactional buyer queue first; the 200-row launch batch runs last
    // before the legacy fallback, so a full launch backlog cannot starve buyers.
    const buyer = await drainBuyerQueue();
    const founding_family = await drainFoundingFamilyQueue();
    const queue = await drainNurtureQueue();
    const followup = await drainFollowupQueue();
    const magnet = await drainMagnetQueue();
    const launch = await drainLaunchQueue();
    const legacy_email5 = await legacyEmail5();
    const budget_exhausted = budgetExhausted();
    // Never lets an alert problem fail the drain run.
    const gave_up_alert = await alertFounderOfGiveUps().catch((err) => {
      console.error('nurture-emails: give-up alert pass threw', err instanceof Error ? err.message : String(err));
      return { alerted: 0, held: 'threw' };
    });

    // NEW-3 (2026-11-19): a queue this run could not read is a failed run, not "nothing due".
    const read_failed = readFailures({ buyer, founding_family, queue, followup, magnet, launch, legacy_email5 });
    const read_alert = read_failed.length
      ? await alertReadFailures(read_failed).catch((err) => {
        console.error('nurture-emails: read-failure alert threw', err instanceof Error ? err.message : String(err));
        return { still_failing: read_failed, alerted: false };
      })
      : null;

    console.log(
      `nurture-emails run: queue=${JSON.stringify(
        queue,
      )} followup=${JSON.stringify(followup)} magnet=${JSON.stringify(magnet)} launch=${JSON.stringify(launch)} buyer=${JSON.stringify(buyer)} founding_family=${JSON.stringify(founding_family)} legacy_email5=${JSON.stringify(legacy_email5)} budget_exhausted=${budget_exhausted} gave_up_alert=${JSON.stringify(gave_up_alert)}` +
        (read_failed.length ? ` read_failed=${JSON.stringify(read_failed)} read_alert=${JSON.stringify(read_alert)}` : ''),
    );
    if (read_failed.length) console.error(`nurture-emails: QUEUE READ FAILED this run: ${read_failed.join(', ')}`);

    return new Response(
      JSON.stringify({ success: read_failed.length === 0, queue, followup, magnet, launch, buyer, founding_family, legacy_email5, budget_exhausted, gave_up_alert, ...(read_failed.length ? { read_failed, read_alert } : {}) }),
      {
        status: read_failed.length ? 500 : 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    console.error('nurture-emails error:', message, stack);
    return new Response(
      JSON.stringify({ error: 'Internal error processing nurture batch.' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
