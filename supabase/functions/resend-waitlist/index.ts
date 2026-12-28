// At-signup email builders come from the canonical shared email library.
// resend-waitlist previously inlined a verbatim, collision-renamed copy of
// _shared/nurture-email-templates.ts; that duplicate has been removed so
// _shared is the single source of truth for these templates.
import { buildQuizEmail1 } from '../_shared/lead-track-templates.ts';
import { ubdShopLive } from '../_shared/book-shop.ts';
import { buildBackToEdenChapter1Email, buildBandWaitlistEmail, buildHerbActivityWelcomeEmail, buildUnschooledIntroEmail, buildHomeschoolEmail, buildSeedlingsMagnetEmail, buildSproutsMagnetEmail } from '../_shared/welcome-email-templates.ts';
import { ADVENT_SOURCE, buildAdventConfirmEmail } from '../_shared/advent-email.ts';
import { bandFromSource, buildBandWaitlistRow } from '../_shared/band-waitlist.ts';
import { buildCcpWelcomeEmail, buildPodcastWelcomeEmail } from '../_shared/podcast-email-templates.ts';
import { applyUnsub, type EmailList, PODCAST_SHOW_LIST } from '../_shared/email-unsubscribe.ts';
import { tagEmailHtml, type EmailTag } from '../_shared/email-utm.ts';
import { welcomeTags } from '../_shared/welcome-tags.ts';
import { addContactToSegment, ensureSegments, setContactProperties, type ContactProperties } from '../_shared/resend-contacts.ts';
import { CCP_SENDER, cleanPodcastShows, senderForList, podcastSegments, podcastSource, sendsCcpWelcome, sendsTttWelcome } from '../_shared/podcast-shows.ts';
import { escapeHtml } from '../_shared/html-escape.ts';
import { bumpRateBucket, clientIp } from '../_shared/rate-bucket.ts';
import { pgrstFetch } from '../_shared/pgrst-retry.ts';
import { sendMetaCapiLead } from '../_shared/meta-capi.ts';
import { getCallerUser } from '../_shared/caller-user.ts';
import { applyMemberRetake, memberRetakeUserId } from '../_shared/quiz-member-retake.ts';
import { insertOrFetchWithRetry, sendWelcomeWithRetry, type WelcomeSendResult } from '../_shared/signup-safety.ts';
import { centralMorningLabel, nextMorningSendAt } from '../_shared/next-morning.ts';
import { cleanHeardAbout } from '../_shared/heard-about.ts';
import { FREE_WEEK_LESSON_NUMBERS, FREE_WEEK_START_WEEK_POSITION, freeWeekLessonSendAt, freeWeekStartWeekSendAt, lessonPosition } from '../_shared/free-week-lessons.ts';
import { alertFounder } from '../_shared/founder-alert.ts';
import { attributionFillFilter, attributionPatch, type SignupAttribution } from '../_shared/signup-attribution.ts';
import { buildSignupEventRow, recordSignupEvent } from '../_shared/signup-events.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const RESEND_CONTACTS_KEY = Deno.env.get('RESEND_CONTACTS_KEY');
// Master audience UUID — single destination for all contact writes post-Stage 2.
// Falls back to legacy RESEND_AUDIENCE_ID during rollout (same UUID today).
const RESEND_MASTER_AUDIENCE_ID =
  Deno.env.get('RESEND_MASTER_AUDIENCE_ID') ?? Deno.env.get('RESEND_AUDIENCE_ID');

const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

// ── Entry funnel resolution ──
// Values come from the public.entry_funnel Postgres enum. The enum also still
// holds app_beta, course_tier2 and community (existing rows keep them); this
// function stopped accepting those retired funnels on 2026-09-15, so a request
// naming one now gets the same "could not resolve" 400 as any unknown funnel.
type EntryFunnel =
  | 'edens_table'
  | 'herb_activity'
  | 'homeschool'
  | 'podcast'
  | 'quiz_funnel';

// herb_activity (2026-12-23, Camila: "Herb activity only"): the weekly herb activity email. A list of its own: no
// Resend contact, no Friday list, no other sequence; one welcome, then list-send's Monday email.
const VALID_FUNNELS = new Set<EntryFunnel>([
  'edens_table',
  'herb_activity',
  'homeschool',
  'podcast',
  'quiz_funnel',
]);

// Legacy frontend sends audienceId; map to the entry_funnel taxonomy.
// Compatibility layer retained through Lane C Stage 3; drop once the
// frontend sends entry_funnel directly.
// The course_tier2 and app_beta audience ids were removed 2026-09-15 (retired funnels).
const LEGACY_AUDIENCE_TO_FUNNEL: Record<string, EntryFunnel> = {
  'a48cb66e-b2a9-461d-98a6-bb1b12f72693': 'edens_table',
};

const CONSTITUTION_SLUG_MAP: Record<string, { slug: string; name: string }> = {
  "Hot / Dry / Tense": { slug: "burning-bowstring", name: "The Burning Bowstring" },
  "Hot / Dry / Relaxed": { slug: "open-flame", name: "The Open Flame" },
  "Hot / Damp / Tense": { slug: "pressure-cooker", name: "The Pressure Cooker" },
  "Hot / Damp / Relaxed": { slug: "overflowing-cup", name: "The Overflowing Cup" },
  "Cold / Dry / Tense": { slug: "drawn-bowstring", name: "The Drawn Bowstring" },
  "Cold / Dry / Relaxed": { slug: "spent-candle", name: "The Spent Candle" },
  "Cold / Damp / Tense": { slug: "frozen-knot", name: "The Frozen Knot" },
  "Cold / Damp / Relaxed": { slug: "still-water", name: "The Still Water" },
};

// Name and slug come ONLY from the server-side map. The caller's own
// constitutionName/Nickname/Slug used to win here, which let any POST put
// arbitrary text into the Email 1 subject and body and into the stored queue rows.
function getSlugInfo(constitutionType: string): { slug: string; name: string } | null {
  return CONSTITUTION_SLUG_MAP[constitutionType] ?? null;
}

// ── Email builders ──

// The welcome builders (homeschool waitlist, Sprouts and Seedlings free week) and their
// chrome moved to _shared/welcome-email-templates.ts on 2026-09-15 so they share the
// look of the other emails. Wording unchanged; see that file.

// buildFoundationsEmail (Foundations Course waitlist) and buildAppBetaEmail (Apothecary
// beta, 'launch on July 7, 2026' with old prices) lived here until 2026-09-15, and
// buildCommunityEmail lived after buildHomeschoolEmail. Their funnels (course_tier2, app_beta, community) had no
// caller left on the site. Founder decision 2026-09-15: deleted, recoverable from git
// history.

// ── Phase 3.1 Day-1: source-branched email builders for edens_table funnel ──
// One welcome email per /homeschool CTA. Day-7 Week-2 send is Phase 3.1.2.

// The Founders Club welcome ("Preorders are open now ... $249") and its
// founding-window check lived here until 2026-09-12. Deleted with the
// print-first pivot; recover from git history (f0d7399) for phase two.

// The retired at-signup assessment email (constitutionProfiles + buildAssessmentEmail:
// per-Pattern intro/patterns/needs/herbs/Biblical anchor and the $4.99 guide CTA) lived
// here until 2026-09-15. It had no caller since Email 1 moved to _shared
// buildNurtureEmail1 (itself replaced by lead-track-templates buildQuizEmail1, 2026-10-15). Its copy differs from src/lib/constitution-data.ts; recover it
// from git history (last commit before this removal) if it is ever wanted.

// ── A family who once unsubscribed signs up again (2026-11-17, Lane 2 area 8 U3) ──
// Founder tap "Let them back in": the series they just asked for comes back for them (free
// week, quiz or Advent); their other opt-outs stay; hard bounces and spam complaints stay
// blocked. public.reopen_series_on_signup clears THAT series' queue rows that were cancelled
// because of the old opt-out (they would block the fresh queue on its unique keys), stamps the
// Advent re-sign-up time, and records the return; it never deletes an opt-out record. The
// drips then send rows queued after the opt-out (public.email_send_blocked). Call it BEFORE
// the series' queue insert. Never throws: on any failure the sign-up carries on exactly as it
// did before this change (welcome only), and the error is logged.
type ReturnSeries = 'free_week' | 'quiz' | 'advent_2026';
async function reopenSeriesOnSignup(
  email: string,
  series: ReturnSeries,
  band?: 'sprouts' | 'seedlings',
): Promise<{ action?: string; cleared_cancelled_rows?: number; resend_unsubscribe_off?: boolean } | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/reopen_series_on_signup`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_SERVICE_ROLE_KEY!,
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_email: email, p_series: series, p_band: band ?? null }),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body || typeof body !== 'object') {
      console.error('reopen_series_on_signup failed', { series, status: r.status, body: JSON.stringify(body)?.slice(0, 300) });
      return null;
    }
    if (body.action && body.action !== 'none') console.log('reopen_series_on_signup', series, JSON.stringify(body));
    return body;
  } catch (e) {
    console.error('reopen_series_on_signup threw', { series, error: String(e).slice(0, 300) });
    return null;
  }
}

// Advent returnee only: Resend skips a contact whose own `unsubscribed` flag is true, and every
// opt-out is pushed to Resend that way, so the Sunday Broadcasts would never reach them. Their
// Friday letters stay off because broadcast_audience still leaves them out of every Friday list
// (only advent_2026 takes them back). The resulting contact.updated with unsubscribed:false is
// ignored by resend-webhook. Returns true when Resend accepted the change.
async function resendContactSubscribedAgain(email: string): Promise<boolean> {
  const key = RESEND_CONTACTS_KEY || RESEND_API_KEY;
  if (!key) {
    console.error('resendContactSubscribedAgain: no Resend key');
    return false;
  }
  try {
    const res = await fetch(`https://api.resend.com/contacts/${encodeURIComponent(email)}`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ unsubscribed: false }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      console.error('resendContactSubscribedAgain refused', res.status, (await res.text().catch(() => '')).slice(0, 200));
      return false;
    }
    await res.body?.cancel();
    return true;
  } catch (e) {
    console.error('resendContactSubscribedAgain failed', String(e).slice(0, 300));
    return false;
  }
}

// ── Send email helper ──

// Returns what Resend really did (2026-11-12, area 5 F1): a refusal used to be
// logged and then counted as sent. One retry for a 429 / 5xx / network failure,
// one Idempotency-Key per sign-up request across both tries (_shared/signup-safety.ts).
async function sendEmail(to: string, subject: string, html: string, list: EmailList, utm: EmailTag, fromOverride?: string): Promise<WelcomeSendResult> {
  const { html: unsubHtml, headers: unsubHeaders } = await applyUnsub(html, to, list);
  // UTM tags on every edeninstitute.health link (founder rule 2026-10-08, _shared/email-utm.ts).
  const finalHtml = tagEmailHtml(unsubHtml, utm);
  const payload = {
    // The podcast list is its own brand; everything else stays The Eden Institute.
    // 2026-12-10: a Crunchy Christian Podcast welcome passes its own sender (fromOverride).
    // 2026-12-15 (#949 review): the per-show lists keep their show's sender (senderForList, tested).
    from: senderForList(list, fromOverride),
    reply_to: 'hello@edeninstitute.health',
    to: [to],
    subject,
    html: finalHtml,
    headers: unsubHeaders,
    // 2026-12-18 (Lane 1): tag the welcome like every other send, so resend-webhook stores email_key and the
    // evening recap stops showing it as "(untagged)". The welcome key is utm.campaign (call site below).
    tags: welcomeTags(utm.campaign),
  };

  const result = await sendWelcomeWithRetry(payload, {
    apiKey: RESEND_API_KEY ?? '',
    idempotencyKey: `welcome/${crypto.randomUUID()}`,
  });
  if (!result.ok) {
    console.error('Email send failed:', result.status, result.attempts, result.error ?? '');
  } else {
    console.log('Email sent successfully:', JSON.stringify({ id: result.id, attempts: result.attempts }));
  }
  return result;
}

// ── Main handler ──

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (
      !RESEND_API_KEY
      || !RESEND_CONTACTS_KEY
      || !RESEND_MASTER_AUDIENCE_ID
      || !SUPABASE_URL
      || !SUPABASE_SERVICE_ROLE_KEY
    ) {
      console.error('Missing env vars:', {
        hasSendKey: !!RESEND_API_KEY,
        hasContactsKey: !!RESEND_CONTACTS_KEY,
        hasMasterAudience: !!RESEND_MASTER_AUDIENCE_ID,
        hasSupabaseUrl: !!SUPABASE_URL,
        hasServiceRoleKey: !!SUPABASE_SERVICE_ROLE_KEY,
      });
      return json(500, { error: 'Server configuration error' });
    }

    const body = await req.json();
    const {
      firstName,
      email,
      audienceId,
      source: sourceRaw,
      constitutionType,
      entry_funnel: providedFunnel,
      consents: consentsRaw,
      source_url: sourceUrlRaw,
      referrer: referrerRaw,
      utm_source: utmSourceRaw,
      utm_medium: utmMediumRaw,
      utm_campaign: utmCampaignRaw,
      utm_term: utmTermRaw,
      utm_content: utmContentRaw,
      fbEventId,
      marketingConsent,
      phone: phoneRaw,
      smsConsent,
      heard_about: heardAboutRaw,
      last: lastRaw,
    } = body;

    // Attribution fields go straight into waitlist_signups (plain text / jsonb
    // columns, no length checks), so they are bounded here. Oversized or
    // non-string values are truncated or dropped, never rejected, so a real
    // signup is not blocked by a long tracking URL.
    // 2026-12-10 (/podcasts, Camila's taps): a podcast sign-up says which show(s), CCP and/or TTT. Older forms send
    // none = Tales & Table Talk. The /podcasts form's 'podcasts_page' source is stored with the choice in it
    // (podcasts_page_ccp / _ttt / _both), so Postgres keeps it, not only Resend (_shared/podcast-shows.ts).
    const podcastShows = providedFunnel === 'podcast' ? cleanPodcastShows(body.podcast_shows) : null;
    const source = podcastSource(str(sourceRaw, 100), podcastShows);
    // "How did you hear about us?" (2026-11-24, _shared/heard-about.ts): optional; anything unknown is dropped.
    const heardAbout = cleanHeardAbout(heardAboutRaw);
    const source_url = str(sourceUrlRaw, 2048);
    const referrer = str(referrerRaw, 2048);
    const utm_source = str(utmSourceRaw, 256);
    const utm_medium = str(utmMediumRaw, 256);
    const utm_campaign = str(utmCampaignRaw, 256);
    const utm_term = str(utmTermRaw, 256);
    const utm_content = str(utmContentRaw, 256);
    const consents: Record<string, unknown> =
      consentsRaw && typeof consentsRaw === 'object' && !Array.isArray(consentsRaw) &&
        JSON.stringify(consentsRaw).length <= 2000
        ? consentsRaw as Record<string, unknown>
        : {};

    if (!email || typeof email !== 'string' || email.length > 254) {
      return json(400, { error: 'Email is required' });
    }

    // v3.34: tolerate empty firstName for auto-submit logged-in path (Phase 5
    // fix #3 / launch-blocker #57). Logged-in user_metadata.first_name may be
    // null and profiles.display_name may not yet be populated. Default to a
    // personable fallback rather than 400-ing the request — nurture email
    // greetings render "Hi Friend," in this edge case, which is acceptable.
    // Markup characters are stripped at intake because the stored name is
    // re-rendered later by other templates (magnet day 7, list-announce, launch
    // sequence). Real names never contain them; apostrophes and ampersands stay.
    const firstNameRaw = typeof firstName === 'string' ? firstName.replace(/[<>"`]/g, '').trim().slice(0, 100) : '';
    const firstNameSafe = firstNameRaw || 'Friend';
    const firstNameHtml = escapeHtml(firstNameSafe);

    const normalizedEmail = String(email).trim().toLowerCase();

    // Reject clearly-undeliverable / mistyped domains (e.g. gmail.con,
    // gmail.co, live.con, passmail.ner) before creating a Resend contact
    // that can only hard-bounce. Mirrors client-side src/lib/emailTypos.ts.
    if (!hasDeliverableShape(normalizedEmail)) {
      return json(400, { error: 'That email address does not look complete. Please check it and try again.' });
    }

    const emailTypoSuggestion = detectEmailTypo(normalizedEmail);
    if (emailTypoSuggestion) {
      return json(400, { error: `That email address looks misspelled. Did you mean ${emailTypoSuggestion}?`, suggestion: emailTypoSuggestion });
    }

    // ── Band waitlists (Cultivators, Practitioners), 2026-09-24 ──
    // Validated up front so a mistyped phone is a clean 400 before anything is
    // written or sent. The row itself is written after the waitlist_signups step.
    const waitlistBand = bandFromSource(source);
    let bandRow: Record<string, unknown> | null = null;
    if (waitlistBand) {
      const built = buildBandWaitlistRow({
        email: normalizedEmail,
        band: waitlistBand,
        firstName: firstNameRaw || null,
        phoneRaw,
        smsConsent,
        sourceUrl: source_url,
        now: new Date(),
      });
      if (!built.ok) return json(400, { error: built.error });
      bandRow = built.row;
    }

    // Per-connection throttle. This endpoint is public (verify_jwt=false) and
    // sends email, so unthrottled it is an email bomb and a Resend quota drain.
    // Fails open (null) so a limiter outage never blocks lead capture.
    const ip = clientIp(req);
    if (ip) {
      const n = await bumpRateBucket({
        supabaseUrl: SUPABASE_URL,
        serviceKey: SUPABASE_SERVICE_ROLE_KEY,
        key: `waitlist_ip:${ip}`,
        windowSeconds: 600,
      });
      if (n !== null && n > 20) {
        // Wording approved by the founder 2026-09-15 (same line on all three public forms).
        return json(429, { error: 'We have received several forms from you in the last few minutes. Please wait a few minutes and try again, or email us at hello@edeninstitute.health.', code: 'RATE_LIMITED' });
      }
    }

    // ── Resolve entry_funnel ──
    // Precedence: explicit entry_funnel → constitution_assessment source →
    // legacy audienceId mapping → homeschool source keyword.
    let entry_funnel: EntryFunnel | null = null;
    if (providedFunnel && VALID_FUNNELS.has(providedFunnel as EntryFunnel)) {
      entry_funnel = providedFunnel as EntryFunnel;
    } else if (source === 'constitution_assessment') {
      entry_funnel = 'quiz_funnel';
    } else if (audienceId && LEGACY_AUDIENCE_TO_FUNNEL[audienceId]) {
      entry_funnel = LEGACY_AUDIENCE_TO_FUNNEL[audienceId];
    } else if (source === 'homeschool') {
      entry_funnel = 'homeschool';
    }

    if (!entry_funnel) {
      return json(400, {
        error: 'Could not resolve entry_funnel; provide entry_funnel or a known audienceId',
      });
    }

    // ── Step 1: Supabase-first waitlist_signups UPSERT (non-quiz paths) ──
    // For entry_funnel='quiz_funnel', the quiz_completions AFTER INSERT and
    // AFTER UPDATE triggers maintain the waitlist_signups row. Skip explicit
    // upsert here to keep the trigger as single owner of that row.
    let waitlistId: string | null = null;
    let existingResendContactId: string | null = null;
    // Audit sec 5 fix 2: true when this request created the list row, false when the family was already on it.
    let newSignup: boolean | null = null;
    if (entry_funnel !== 'quiz_funnel') {
      const upsertResult = await waitlistUpsert({
        email: normalizedEmail,
        first_name: firstNameSafe,
        entry_funnel,
        source: source ?? null,
        source_url: source_url ?? null,
        referrer: referrer ?? null,
        utm_source: utm_source ?? null,
        utm_medium: utm_medium ?? null,
        utm_campaign: utm_campaign ?? null,
        utm_term: utm_term ?? null,
        utm_content: utm_content ?? null,
        consents: consents ?? {},
      });
      if (upsertResult) {
        waitlistId = upsertResult.id;
        existingResendContactId = upsertResult.resend_contact_id;
        newSignup = upsertResult.created;
      } else {
        // 2026-11-12 (area 5 F4): the sign-up still goes on (welcome, drip), but a
        // family with no waitlist_signups row is missing from the Friday emails, the
        // digest and the nightly contact sync, so the founder hears about it.
        await alertFounder(
          `Sign-up NOT saved (${entry_funnel})`,
          [
            'A family signed up on the site, but their sign-up could not be saved to the list after 2 tries.',
            '',
            `Email: ${normalizedEmail}`,
            `First name: ${firstNameSafe || '(none)'}`,
            `Funnel: ${entry_funnel}, source: ${source ?? 'none'}`,
            '',
            entry_funnel === 'herb_activity'
              ? 'They were shown an error and asked to try again, and no welcome email went out: for the herb activity the saved sign-up IS the list.'
              : 'Their welcome email still goes out, but they are not on the list for the Friday emails or the morning digest.',
            'To fix it: ask Claude to add this sign-up to waitlist_signups.',
            '',
            '(Sent by resend-waitlist.)',
          ].join('\n'),
          'resend-waitlist',
        );
        // 2026-12-23 (review of #1004): the herb activity list is read straight from this row, so a sign-up that was
        // not saved must not be told "You're in". Every other funnel carries on as before.
        if (entry_funnel === 'herb_activity') {
          return json(503, { error: 'Something went wrong. Please try again in a moment.' });
        }
      }
    }

    // ── Step 1a: "How did you hear about us?" (2026-11-24) ──
    // The upsert above is a no-op for a family already on the list, so the answer is written here, on whichever row
    // it returned, and only if that row has none yet (the first answer is kept). Non-fatal: never blocks a sign-up.
    if (heardAbout && waitlistId) {
      try {
        const r = await fetch(`${SUPABASE_URL}/rest/v1/waitlist_signups?id=eq.${encodeURIComponent(waitlistId)}&heard_about=is.null`, {
          method: 'PATCH',
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY!,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal',
          },
          body: JSON.stringify({ heard_about: heardAbout }),
        });
        if (!r.ok) console.error('heard_about not saved', r.status, (await r.text()).slice(0, 300));
      } catch (e) {
        console.error('heard_about save error', String(e));
      }
    }

    // ── Step 1a2: the sign-up EVENT (marketing audit sec 5, fix 2; 2026-11-30) ──
    // waitlist_signups keeps one row per (email, funnel), so a family's second offer on the same funnel
    // (Seedlings after Sprouts, Advent, Back to Eden Ch1) and the channel that brought them back were lost.
    // One append-only signup_events row per accepted sign-up keeps them (_shared/signup-events.ts).
    // Best effort: a failure is logged and the sign-up carries on.
    const signupEventSaved = await recordSignupEvent(
      buildSignupEventRow({
        email: normalizedEmail,
        entryFunnel: entry_funnel,
        source: source ?? null,
        sourceUrl: source_url ?? null,
        referrer: referrer ?? null,
        utm: {
          utm_source: utm_source ?? null,
          utm_medium: utm_medium ?? null,
          utm_campaign: utm_campaign ?? null,
          utm_term: utm_term ?? null,
          utm_content: utm_content ?? null,
        },
        lastRaw,
        heardAbout: heardAbout ?? null,
        waitlistSignupId: waitlistId,
        newSignup,
      }),
      { supabaseUrl: SUPABASE_URL!, serviceKey: SUPABASE_SERVICE_ROLE_KEY! },
    );
    // 2026-12-23 (review of #1004): for a family ALREADY on the herb activity list this event is the only record that
    // she signed up again, and it is what brings her back if she had left the list (public.list_send_audience compares
    // her latest sign-up with her opt-out). If it was not saved she could be told "You're in" and get nothing, so the
    // founder hears about it.
    if (entry_funnel === 'herb_activity' && newSignup === false && !signupEventSaved) {
      await alertFounder(
        'Herb activity sign-up: check this family is on the list',
        [
          'A family who was already on the herb activity list signed up again, but the record of this sign-up could not be saved.',
          '',
          `Email: ${normalizedEmail}`,
          '',
          'If she had unsubscribed from the herb activity emails before, she is still off the list and will not get Monday\'s email.',
          'To fix it: ask Claude to check this address on the herb activity list.',
          '',
          '(Sent by resend-waitlist.)',
        ].join('\n'),
        'resend-waitlist',
      );
    }

    // ── Step 1b: band waitlist row ──
    // One row per (email, band), written on EVERY band-waitlist signup, including
    // people already in waitlist_signups (whose insert above is a no-op on
    // conflict, which is how this interest used to be lost). Non-fatal: the email
    // is already captured above, so a failure here is logged, not surfaced.
    if (bandRow) {
      try {
        const r = await fetch(`${SUPABASE_URL}/rest/v1/band_waitlist?on_conflict=email,band`, {
          method: 'POST',
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY!,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
            'Content-Type': 'application/json',
            // merge-duplicates updates only the columns sent, so a later signup
            // without a phone never erases an earlier phone or consent.
            'Prefer': 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify(bandRow),
        });
        if (!r.ok) console.error('band_waitlist upsert failed', r.status, (await r.text()).slice(0, 300));
      } catch (e) {
        console.error('band_waitlist upsert error', String(e));
      }
    }

    // ── Step 1c: seasonal opt-in row (Plants of the Nativity, Advent 2026) ──
    // Written on EVERY Advent sign-up, including people already on the list, whose
    // waitlist_signups insert above is a no-op on conflict and keeps their old source
    // (the band_waitlist lesson). public.broadcast_audience('advent_2026') reads this
    // table, so a family missing here would not get the four Sunday emails. Non-fatal,
    // but the founder hears about a failure: it is the only record of the opt-in.
    if (source === ADVENT_SOURCE) {
      try {
        const r = await fetch(`${SUPABASE_URL}/rest/v1/seasonal_optins?on_conflict=email,series`, {
          method: 'POST',
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY!,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
            'Content-Type': 'application/json',
            'Prefer': 'resolution=ignore-duplicates,return=minimal',
          },
          body: JSON.stringify({
            email: normalizedEmail,
            series: ADVENT_SOURCE,
            first_name: firstNameSafe || null,
            source_url: source_url ?? null,
          }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
      } catch (e) {
        console.error('seasonal_optins insert failed', String(e));
        await alertFounder(
          'Advent sign-up NOT saved',
          [
            'A family signed up for Plants of the Nativity, but the opt-in could not be saved.',
            '',
            `Email: ${normalizedEmail}`,
            `Error: ${String(e).slice(0, 300)}`,
            '',
            `They get the "You're in" email, but they will NOT get the four Sunday emails until this is fixed.`,
            'To fix it: ask Claude to add this email to seasonal_optins (series advent_2026).',
            '',
            '(Sent by resend-waitlist.)',
          ].join('\n'),
          'resend-waitlist',
        );
      }

      // 2026-11-17 (area 8 U3): a family who had unsubscribed and signs up for Advent gets the
      // four Sundays (broadcast_audience advent_2026 compares their latest Advent sign-up with
      // their opt-outs). Resend must also stop skipping them. If that fails, the founder hears
      // about it, because the "You're in" note below promises the Sundays.
      const reopened = await reopenSeriesOnSignup(normalizedEmail, 'advent_2026');
      if (reopened?.resend_unsubscribe_off && !(await resendContactSubscribedAgain(normalizedEmail))) {
        await alertFounder(
          'Advent sign-up: could not turn their emails back on in Resend',
          [
            'A family who had unsubscribed earlier signed up for Plants of the Nativity again.',
            'Their sign-up is saved, but Resend still has them marked unsubscribed, so the four Sunday',
            'emails would skip them.',
            '',
            `Email: ${normalizedEmail}`,
            '',
            'To fix it: ask Claude to set this contact to subscribed in Resend (unsubscribed: false).',
            'Their Friday letters stay off either way.',
            '',
            '(Sent by resend-waitlist.)',
          ].join('\n'),
          'resend-waitlist',
        );
      }
    }

    // ── Step 2: Resend contact create in master audience ──
    // Idempotent at the Resend level (existing email in audience returns 409;
    // we handle that as success). Skipped if the Supabase row already has a
    // resend_contact_id from a prior sync.
    let resendContactId: string | null = existingResendContactId;
    let createdContactNow = false;
    // 2026-12-23: a herb activity sign-up is NOT written to Resend's contact list. She asked for the Monday herb
    // email only, and that list lives in Postgres (public.list_send_audience 'herb_activity'). With no contact
    // there is also nothing for Resend to report back to resend-webhook about her.
    if (!resendContactId && entry_funnel !== 'herb_activity') {
      try {
        const contactRes = await fetch(
          `https://api.resend.com/audiences/${RESEND_MASTER_AUDIENCE_ID}/contacts`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${RESEND_CONTACTS_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email: normalizedEmail,
              first_name: firstNameSafe,
              unsubscribed: false,
            }),
          }
        );
        if (contactRes.ok) {
          const contactData = await contactRes.json();
          resendContactId = contactData?.id ?? null;
          createdContactNow = true;
          console.log('Resend contact created:', resendContactId);
        } else if (contactRes.status === 409) {
          // Contact already exists in this audience. Not an error, just means
          // the signup came through a path where we don't yet know the prior
          // resend_contact_id. A follow-up GET can retrieve it; for now we
          // leave resend_contact_id null and let reconciliation fill it in.
          console.log('Resend contact already exists (409)');
        } else {
          const errText = await contactRes.text().catch(() => '');
          console.warn('Resend contact create failed:', contactRes.status, errText);
          // Non-fatal. The waitlist_signups row exists; the needs_sync partial
          // index lets a reconciliation worker pick it up on a later pass.
        }
      } catch (resendErr) {
        console.warn('Resend contact create exception:', String(resendErr));
      }
    }

    // ── Step 2b: podcast show segments (2026-12-10) ──
    // One static Resend segment per show, so each show's list can be mailed apart. After Step 2, so the contact
    // exists (created now, or already there: 409). Best effort, like every contact write here: a miss is logged and
    // the sign-up carries on (the show is also in waitlist_signups.source / signup_events).
    if (podcastShows) {
      try {
        const names = podcastSegments(podcastShows);
        const ensured = await ensureSegments(names);
        for (const name of names) {
          const id = ensured.ids.get(name);
          if (!id) { console.error('podcast segment missing', name); continue; }
          const r = await addContactToSegment(normalizedEmail, id);
          if (!r.ok) console.error('podcast segment add failed', name, r.status, r.error ?? '');
        }
      } catch (segErr) {
        console.error('podcast segment step error', String(segErr));
      }
    }

    // ── Step 3: Mark waitlist_signups synced (non-quiz paths) ──
    if (waitlistId && resendContactId) {
      await waitlistMarkSyncedById(waitlistId, resendContactId).catch((e) =>
        console.warn('waitlist_signups sync update failed:', String(e))
      );
    }

    // ── Step 4: Quiz completion path (behavior preserved) ──
    // quiz_completions INSERT/UPDATE triggers (migrations 20260423232500 and
    // 20260423235500) maintain the waitlist_signups row for entry_funnel='quiz_funnel'.
    const slugInfo = source === 'constitution_assessment' && typeof constitutionType === 'string'
      ? getSlugInfo(constitutionType)
      : null;
    if (source === 'constitution_assessment' && constitutionType && !slugInfo) {
      // Same outcome as the balanced path, which sends no constitutionType.
      console.warn('constitution_assessment with unrecognised constitutionType; skipping drip');
    }
    if (slugInfo) {
      const name = slugInfo.name;
      const slug = slugInfo.slug;

      const checkRes = await pgrstFetch(
        `${SUPABASE_URL}/rest/v1/quiz_completions?email=eq.${encodeURIComponent(normalizedEmail)}&select=id,email_1_sent_at&limit=1`,
        {
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );
      // A failed lookup must not fall into the first-time branch: that re-sends
      // Email 1 to a retaker and re-arms their already-sent drip rows.
      if (!checkRes.ok) {
        console.error('quiz_completions lookup failed', checkRes.status);
        return json(503, { error: 'Something went wrong. Please try again.' });
      }
      const existing = await checkRes.json();
      const alreadyNurtured =
        Array.isArray(existing) && existing.length > 0 && existing[0].email_1_sent_at;

      if (alreadyNurtured) {
        // Retake. Update constitution fields; the AFTER UPDATE trigger refreshes
        // waitlist_signups.metadata to the latest result while preserving entered_at.
        console.log('Existing nurture sequence — updating constitution info only');
        await pgrstFetch(
          `${SUPABASE_URL}/rest/v1/quiz_completions?email=eq.${encodeURIComponent(normalizedEmail)}`,
          {
            method: 'PATCH',
            headers: {
              'apikey': SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal',
            },
            body: JSON.stringify({
              constitution_type: slug,
              constitution_name: name,
              constitution_nickname: name,
            }),
          }
        );
      } else {
        // First-time completion. Insert the row (AFTER INSERT trigger creates
        // the waitlist_signups row) and schedule the 4-email nurture drip.
        const now = new Date();
        const nowIso = now.toISOString();

        if (Array.isArray(existing) && existing.length > 0) {
          await pgrstFetch(
            `${SUPABASE_URL}/rest/v1/quiz_completions?email=eq.${encodeURIComponent(normalizedEmail)}`,
            {
              method: 'PATCH',
              headers: {
                'apikey': SUPABASE_SERVICE_ROLE_KEY,
                'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal',
              },
              body: JSON.stringify({
                constitution_type: slug,
                constitution_name: name,
                constitution_nickname: name,
                email_1_sent_at: nowIso,
                email_2_sent_at: nowIso,
                email_3_sent_at: nowIso,
                email_4_sent_at: nowIso,
              }),
            }
          );
        } else {
          const insRes = await fetch(`${SUPABASE_URL}/rest/v1/quiz_completions`, {
            method: 'POST',
            headers: {
              'apikey': SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal',
            },
            body: JSON.stringify({
              email: normalizedEmail,
              first_name: firstNameSafe,
              constitution_type: slug,
              constitution_name: name,
              constitution_nickname: name,
              email_1_sent_at: nowIso,
              email_2_sent_at: nowIso,
              email_3_sent_at: nowIso,
              email_4_sent_at: nowIso,
            }),
          });
          if (!insRes.ok && insRes.status !== 409) console.error('quiz_completions insert failed', insRes.status);
        }
        console.log('Quiz completion recorded, scheduling nurture emails');

        // Producer side of Lock #48 (v3.34 Item A): Email 1 ships synchronously
        // via Resend (immediate user-facing signal). Emails 2-4 are enqueued
        // into public.nurture_email_queue; the cron-driven nurture-emails EF
        // (consumer) drains the queue and sends synchronously using the CURRENT
        // Sending API key. Replaces Resend `scheduled_at` which binds each
        // pre-scheduled send to the originating API key — see
        // feedback_resend_scheduled_at_brittle.md and the coliveira77 incident.
        const enqueueNurture = async () => {
          try {
            const sendHeaders = {
              'Authorization': `Bearer ${RESEND_API_KEY}`,
              'Content-Type': 'application/json',
            };
            const from = 'Camila at The Eden Institute <hello@edeninstitute.health>';
            const replyTo = 'hello@edeninstitute.health';

            // Email 1: synchronous send. Tagged so the founder dashboard's
            // engagement view attributes opens/clicks to this first touch,
            // matching the campaign/email_key tags the nurture-emails EF sets
            // on Emails 2-7 (see public.email_events + resend-webhook).
            // 2026-10-15: the approved quiz-track Email 1 (lead-track-templates.ts).
            const e1 = buildQuizEmail1(firstNameSafe, name, slug);
            const e1u = await applyUnsub(e1.html, normalizedEmail, 'constitution');
            const e1Res = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: sendHeaders,
              body: JSON.stringify({
                from,
                reply_to: replyTo,
                to: [normalizedEmail],
                subject: e1.subject,
                html: tagEmailHtml(e1u.html, { medium: 'nurture', content: 'constitution_1', campaign: 'constitution' }),
                headers: e1u.headers,
                tags: [
                  { name: 'campaign', value: 'constitution' },
                  { name: 'email_key', value: 'constitution_1' },
                ],
              }),
            });
            if (!e1Res.ok) console.error('Nurture Email 1 send failed', e1Res.status);
            else console.log('Nurture Email 1 sent');

            // 2026-11-17 (area 8 U3): a family who had unsubscribed gets the quiz emails back.
            // Before the upsert below: it clears their opt-out-cancelled quiz rows, which would
            // otherwise make it fail on the (recipient_email, sequence_position) unique key.
            await reopenSeriesOnSignup(normalizedEmail, 'quiz');

            // Emails 2/3/4: UPSERT into nurture_email_queue
            const day2 =new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString();
            const day4 = new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000).toISOString();
            const day6 = new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000).toISOString();
            // 2026-10-15, founder rule: every event gets 3-4 emails, then the shared
            // Friday list. The quiz drip now stops after Emails 2-4 (days 2/4/6); the
            // old day-8 E5 (legacyEmail5 in nurture-emails) and the day 11/14/17 arc
            // (positions 5-7) are retired. Nothing here enqueues 5-7 any more.
            const queueRows = [
              { recipient_email: normalizedEmail, sequence_position: 2, constitution_pattern: name, scheduled_for: day2, status: 'pending' },
              { recipient_email: normalizedEmail, sequence_position: 3, constitution_pattern: name, scheduled_for: day4, status: 'pending' },
              { recipient_email: normalizedEmail, sequence_position: 4, constitution_pattern: name, scheduled_for: day6, status: 'pending' },
            ];
            const queueRes = await fetch(`${SUPABASE_URL}/rest/v1/nurture_email_queue`, {
              method: 'POST',
              headers: {
                'apikey': SUPABASE_SERVICE_ROLE_KEY,
                'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal,resolution=merge-duplicates',
              },
              body: JSON.stringify(queueRows),
            });
            if (!queueRes.ok) {
              const errText = await queueRes.text().catch(() => '<unreadable>');
              console.error('nurture_email_queue UPSERT failed', { status: queueRes.status, body: errText });
            } else {
              console.log('Nurture Emails 2-4 enqueued (days 2/4/6)');
            }
          } catch (nurtureErr) {
            console.error('Nurture enqueue error:', String(nurtureErr));
          }
        };

        // Awaited: the isolate can be torn down once the response is returned,
        // and quiz_completions is already stamped email_1..4_sent_at, so a lost
        // send or enqueue would never be retried. enqueueNurture never throws.
        await enqueueNurture();
      }

      // Signed-in retake (founder decision 2026-09-15). The quiz_completions
      // trigger now only FILLS an empty Pattern on the matching account, so a
      // signed-out submission cannot overwrite a member. When the request
      // carries a valid user JWT for the same email, this is the member
      // retaking the quiz, and their own saved Pattern is updated by user id.
      // Never fatal to the signup.
      const memberUserId = memberRetakeUserId(await getCallerUser(req), normalizedEmail);
      if (memberUserId) {
        const retake = await applyMemberRetake({
          supabaseUrl: SUPABASE_URL,
          serviceKey: SUPABASE_SERVICE_ROLE_KEY,
          userId: memberUserId,
          constitutionType: slug,
        });
        console.log('Signed-in quiz retake applied to own account', { ok: retake.ok });
      }

      // Backfill resend_contact_id on the quiz_funnel waitlist_signups row
      // (which the trigger created/refreshed above).
      if (resendContactId) {
        await waitlistMarkSyncedByFunnel(normalizedEmail, 'quiz_funnel', resendContactId).catch((e) =>
          console.warn('quiz_funnel waitlist sync update failed:', String(e))
        );
      }

      // (2026-11-18, area 11 T3) The quiz page sends the visitor's landing page and UTMs, but the trigger that owns
      // this row has no attribution columns, so they were lost (8 of 8 quiz sign-ups in 30 days). Fill them here,
      // first touch only: the row is written only while it has no landing page yet. Never blocks the sign-up.
      await waitlistFillAttributionByFunnel(normalizedEmail, 'quiz_funnel', {
        source_url, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      }).catch((e) => console.warn('quiz_funnel attribution fill failed:', String(e)));
    }

    // ── Step 5: Welcome email dispatch (non-quiz paths) ──
    let emailContent: { subject: string; html: string } | null = null;
    // utm_content for the welcome: the code-defined name of the branch taken (never the
    // raw request `source`, which is caller-supplied free text on the fallback branch).
    let welcomeKey = 'homeschool';
    if (entry_funnel === 'homeschool') {
      emailContent = buildHomeschoolEmail(firstNameHtml);
    } else if (entry_funnel === 'edens_table') {
      // Phase 3.1 Day-1: source-branched routing for /homeschool CTAs.
      //   'reserve'           → Founders Club welcome (no PDFs)
      //   'sprouts_magnet'    → Sprouts W1 (Lavender) with 6 PDF download buttons
      //   'seedlings_magnet'  → Seedlings W1 (Elderberry) with 6 PDF download buttons
      // Day-7 Week-2 send is Phase 3.1.2 (nurture_email_queue + Vercel cron sender);
      // The Day 0 email no longer promises a Week 2, so there is nothing for a
      // recipient to chase if this enqueue fails. Position 2 now carries the paid
      // Starter Unit offer (founder decision 2026-08-27, one free week per band).
      if (source === 'sprouts_magnet') {
        emailContent = buildSproutsMagnetEmail(firstNameHtml);
        welcomeKey = 'sprouts_magnet';
      } else if (source === 'seedlings_magnet') {
        emailContent = buildSeedlingsMagnetEmail(firstNameHtml);
        welcomeKey = 'seedlings_magnet';
      } else if (source === ADVENT_SOURCE) {
        // 2026-11-17: Plants of the Nativity, four opt-in Sunday emails through Advent.
        // This is only the "You're in" note (founder-approved by inbox proof 2026-11-16);
        // the Sundays are Resend Broadcasts to audience 'advent_2026'. No nurture track.
        emailContent = buildAdventConfirmEmail(firstNameHtml);
        welcomeKey = ADVENT_SOURCE;
      } else if (source === 'back_to_eden_ch1') {
        // 2026-09-25: free Chapter 1 of Back to Eden from /back-to-eden. Its source is
        // excluded from the Eden's Table launch sequence (migration 20260925100000).
        emailContent = buildBackToEdenChapter1Email(firstNameHtml);
        welcomeKey = 'back_to_eden_ch1';
      } else if (source === 'unschooled_intro') {
        // 2026-11-28: free Introduction of Unschooled by Design from /unschooled-by-design. The source
        // is also the book's launch-day list. No follow-up track (fewer, better email).
        emailContent = buildUnschooledIntroEmail(firstNameHtml, { onSale: ubdShopLive() });
        welcomeKey = 'unschooled_intro';
      } else if (waitlistBand) {
        // 'cultivators_waitlist' / 'practitioners_waitlist' (2026-09-24). These used
        // to fall through to the generic homeschool welcome below.
        emailContent = buildBandWaitlistEmail(firstNameHtml, waitlistBand);
        welcomeKey = `${waitlistBand}_waitlist`;
      } else {
        // 'reserve' used to route to the Founders Club welcome ("Preorders are
        // open now, the first 500 kits sell at $249"). Preorders closed on
        // 2026-09-12 (print-first pivot), so that email and its founding-window
        // check were deleted; the source now falls through here like any other.
        // Unknown source on edens_table funnel → legacy Homeschool welcome email
        // (the "Early Access" copy currently deployed; safest fallback for any
        // signups that hit this EF without a source we recognize).
        emailContent = buildHomeschoolEmail(firstNameHtml);
      }
    } else if (entry_funnel === 'herb_activity') {
      // 2026-12-23: the weekly herb activity "You're in" note (words approved by Camila, "Use as written").
      emailContent = buildHerbActivityWelcomeEmail(firstNameHtml);
      welcomeKey = 'herb_activity';
    } else if (entry_funnel === 'podcast' && sendsTttWelcome(podcastShows)) {
      // Tales & Table Talk (edeninstitute.health/podcasts, and the older TTT forms). Its own list, so it never
      // picks up the edens_table launch trigger or list-announce broadcasts. 2026-12-10: only for sign-ups that
      // asked for Tales & Table Talk; a Crunchy Christian Podcast-only sign-up joins its list with no welcome until
      // Camila approves a CCP welcome (her tap: "I draft one, you test it first").
      emailContent = buildPodcastWelcomeEmail(firstNameHtml);
      welcomeKey = 'podcast';
    } else if (entry_funnel === 'podcast' && sendsCcpWelcome(podcastShows)) {
      // Crunchy Christian Podcast only: its own welcome, approved by Camila from the inbox proof 2026-12-10
      // ("Approve, switch it on"), sent as "Crunchy Christian Podcast". A sign-up for both keeps the TTT one above.
      emailContent = buildCcpWelcomeEmail(firstNameHtml);
      welcomeKey = 'podcast_ccp';
    }
    // quiz_funnel is handled by the nurture sequence above.

    // Per-recipient cap on the welcome send: a repeat POST for the same address
    // re-sends it, so without a cap anyone can flood one inbox. Signup itself
    // (row, Resend contact, 200) is unaffected. Fails open on a limiter error.
    let sendAllowed = true;
    if (emailContent) {
      const sendCount = await bumpRateBucket({
        supabaseUrl: SUPABASE_URL,
        serviceKey: SUPABASE_SERVICE_ROLE_KEY,
        key: `waitlist_send:${normalizedEmail}`,
        windowSeconds: 86400,
      });
      sendAllowed = sendCount === null || sendCount <= 3;
      if (!sendAllowed) console.warn('welcome send throttled (per-recipient cap)');
    }

    // welcomeSent is true only when Resend ACCEPTED the welcome (2026-11-12, area 5
    // F1): it is what the form reads (welcome_email_sent) to choose its thank-you
    // screen. A welcome that was tried and not accepted emails the founder (F1/F2).
    let welcomeSent = false;
    const welcomeAttempted = Boolean(emailContent && sendAllowed);
    const isFreeWeek = entry_funnel === 'edens_table' && (source === 'sprouts_magnet' || source === 'seedlings_magnet');
    // 2026-11-13 (area 5 F10, founder tap "Send at 8 AM Central"): the next-morning note
    // goes at 8 AM Central the next morning, so the welcome's "Tomorrow morning I will
    // send you a short note" is true. Worked out once here so the founder alert below
    // and the queue row further down name the same time.
    const nextMorningMs = nextMorningSendAt(Date.now());
    if (emailContent && sendAllowed) {
      let failure: WelcomeSendResult | null = null;
      try {
        // Non-quiz welcomes belong to the homeschool list (edens_table/homeschool
        // funnels), except the podcast welcome, which has its own list so a podcast
        // unsubscribe never touches Eden's Table mail and vice versa.
        // 2026-12-15: each podcast welcome signs its OWN show's list, so its unsubscribe link leaves that show only
        // (a both-shows sign-up gets the Tales & Table Talk welcome; leaving it keeps the Crunchy Christian emails).
        // 2026-12-23: the herb activity welcome signs the herb list, so its unsubscribe leaves only the Monday herb emails.
        const welcomeList: EmailList = entry_funnel === 'podcast'
          ? (welcomeKey === 'podcast_ccp' ? PODCAST_SHOW_LIST.ccp : PODCAST_SHOW_LIST.ttt)
          : entry_funnel === 'herb_activity' ? 'herb_activity' : 'homeschool';
        const sent = await sendEmail(normalizedEmail, emailContent.subject, emailContent.html, welcomeList, { medium: 'welcome', campaign: welcomeKey, content: 'welcome' },
          welcomeKey === 'podcast_ccp' ? CCP_SENDER : undefined);
        welcomeSent = sent.ok;
        if (!sent.ok) failure = sent;
      } catch (emailErr) {
        console.error('Welcome email send error:', String(emailErr));
        failure = { ok: false, status: null, error: String(emailErr).slice(0, 300), attempts: 0 };
      }
      if (failure) {
        const what = failure.status === null
          ? `The send failed before Resend answered (${failure.attempts} ${failure.attempts === 1 ? 'try' : 'tries'}): ${failure.error ?? 'no detail'}`
          : `Resend refused it with ${failure.status} after ${failure.attempts} ${failure.attempts === 1 ? 'try' : 'tries'}: ${failure.error ?? 'no detail'}`;
        const next = isFreeWeek
          ? `Their next-morning note (it has the Week 1 download link) is still queued for ${centralMorningLabel(nextMorningMs)}, then a lesson email each morning on Days 2 to 6, the Day-7 check-in and the Day-10 note. The free-week sign-up form shows an "Open Week 1" button when this happens.`
          : welcomeKey === 'back_to_eden_ch1'
          ? 'Their Chapter 1 follow-up notes were NOT queued, because those notes assume the chapter arrived.'
          : welcomeKey === 'herb_activity'
          ? 'They are on the herb activity list all the same, so the next Monday herb email still reaches them.'
          : 'Nothing else is queued from this sign-up.';
        await alertFounder(
          `Welcome email NOT sent (${welcomeKey})`,
          [
            'A family signed up on the site, but their welcome email did not go out.',
            '',
            `Email: ${normalizedEmail}`,
            `Sign-up: ${welcomeKey} (funnel ${entry_funnel}, source ${source ?? 'none'})`,
            `What happened: ${what}`,
            '',
            next,
            '',
            'To fix it by hand: send them the welcome from hello@ (or reply to them there).',
            '',
            '(Sent by resend-waitlist.)',
          ].join('\n'),
          'resend-waitlist',
        );
      }
    }

    // Enqueue the magnet Day-7 send into
    // public.magnet_email_queue (NOT nurture_email_queue, which is the quiz drip).
    // Drained by the nurture-emails cron. Non-fatal: a failure here never blocks signup.
    //
    // 2026-07-28: position 3 (Day-14 Facebook) is NO LONGER enqueued. A new lead
    // now gets free week 1 inline, free week 2 on day 7, and then the preorder
    // series from day 9 (enqueue_launch_sequence_on_signup, migration
    // 20260728233000). Positions 4-7 chain off 3 via MAGNET_CHAIN_NEXT in
    // nurture-emails, so dropping 3 ends the whole W3-W7 tail without touching
    // the chain map, and without stranding anyone already partway through it.
    //
    // 2026-11-12 (area 5 F2): queued whenever the welcome was TRIED, not only when
    // it went. A welcome that failed used to leave the family with nothing, ever: no
    // next-morning note, no check-in, no Day-10 note. The next-morning note carries
    // the Week 1 download link, so it doubles as the recovery for a lost welcome.
    if (welcomeAttempted && isFreeWeek) {
      try {
        const band = source === 'sprouts_magnet' ? 'sprouts' : 'seedlings';
        // 2026-11-17 (area 8 U3): a family who had unsubscribed gets this free week back.
        // Must run before the insert below: it clears their opt-out-cancelled rows for this
        // band, which would otherwise block it (ignore-duplicates on the unique key).
        await reopenSeriesOnSignup(normalizedEmail, 'free_week', band);
        const nowMs = Date.now();
        const day7 = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
        const day10 = new Date(nowMs + 10 * 24 * 60 * 60 * 1000).toISOString();
        // 2026-10-14 (#352): the next-morning nudge (position 1). Until 2026-11-13 it went
        // 18 hours after sign-up; now 8 AM Central the next morning (area 5 F10, see
        // _shared/next-morning.ts).
        const nextMorning = new Date(nextMorningMs).toISOString();
        // 2026-11-19 (founder-approved): daily Lessons 1-5 (positions 11-15) at 8 AM Central
        // on the 1st to 5th Central days after the next-morning note, i.e. Days 2-6. See
        // _shared/free-week-lessons.ts for why 11-15 (never the dormant 3-7 chain).
        const lessonRows = FREE_WEEK_LESSON_NUMBERS.map((k) => ({
          recipient_email: normalizedEmail,
          first_name: firstNameSafe,
          band,
          sequence_position: lessonPosition(k),
          scheduled_for: new Date(freeWeekLessonSendAt(nextMorningMs, k)).toISOString(),
          status: 'pending',
        }));
        const magnetRows = [
          { recipient_email: normalizedEmail, first_name: firstNameSafe, band, sequence_position: 1, scheduled_for: nextMorning, status: 'pending' },
          ...lessonRows,
          { recipient_email: normalizedEmail, first_name: firstNameSafe, band, sequence_position: 2, scheduled_for: day7, status: 'pending' },
          // 2026-10-14: Day-10 Starter note (nurture-emails position 8), skipped there for owners.
          { recipient_email: normalizedEmail, first_name: firstNameSafe, band, sequence_position: 8, scheduled_for: day10, status: 'pending' },
          // 2026-12-16: Day 30 "start week" note (position 16), 8 AM Central on Day 30; skipped there for owners, buyers
          // and the Jan 3 fresh-start families around that email.
          { recipient_email: normalizedEmail, first_name: firstNameSafe, band, sequence_position: FREE_WEEK_START_WEEK_POSITION, scheduled_for: new Date(freeWeekStartWeekSendAt(nextMorningMs)).toISOString(), status: 'pending' },
        ];
        // ignore-duplicates, not merge: merging would flip an already 'sent'
        // row back to pending with a new date and re-send the day-7 offer to a
        // repeat signup. The first schedule stands.
        const mqRes = await pgrstFetch(`${SUPABASE_URL}/rest/v1/magnet_email_queue?on_conflict=recipient_email,band,sequence_position`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY!,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal,resolution=ignore-duplicates',
          },
          body: JSON.stringify(magnetRows),
        });
        if (!mqRes.ok) {
          const t = await mqRes.text().catch(() => '<unreadable>');
          console.error('magnet_email_queue UPSERT failed', { status: mqRes.status, body: t });
        } else {
          console.log(`Magnet next-morning + lessons 1-5 + day-7 check-in + day-10 note + day-30 note enqueued (${band})`);
        }
      } catch (mqErr) {
        console.error('Magnet enqueue error:', String(mqErr));
      }
    }

    // 2026-10-15: the Back to Eden Chapter 1 track (lead-track-templates.ts), days 2/4/6 after
    // the chapter, into public.followup_email_queue (drained by nurture-emails). Day 6 only
    // sends to someone who tapped Yes on day 2. ignore-duplicates for the same reason as the
    // magnet rows: a repeat request never re-sends a step. Non-fatal.
    if (welcomeSent && entry_funnel === 'edens_table' && source === 'back_to_eden_ch1') {
      try {
        const nowMs = Date.now();
        const day = (n: number) => new Date(nowMs + n * 24 * 60 * 60 * 1000).toISOString();
        const rows = [2, 4, 6].map((d, i) => ({
          recipient_email: normalizedEmail,
          first_name: firstNameSafe,
          track: 'back_to_eden_ch1',
          sequence_position: i + 2,
          scheduled_for: day(d),
          status: 'pending',
        }));
        const fqRes = await pgrstFetch(`${SUPABASE_URL}/rest/v1/followup_email_queue?on_conflict=recipient_email,track,sequence_position`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY!,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal,resolution=ignore-duplicates',
          },
          body: JSON.stringify(rows),
        });
        if (!fqRes.ok) {
          const t = await fqRes.text().catch(() => '<unreadable>');
          console.error('followup_email_queue (Chapter 1 track) insert failed', { status: fqRes.status, body: t });
        } else {
          console.log('Chapter 1 track enqueued (days 2/4/6)');
        }
      } catch (fqErr) {
        console.error('Chapter 1 track enqueue error:', String(fqErr));
      }
    }

    // ── Resend contact properties (nurture roadmap Phase 1, 2026-09-03) ──
    // Point write of what THIS signup tells us: funnel, band, quiz_status. The
    // nightly contact-properties-sync recomputes every key from Postgres
    // (view resend_contact_state_computed), so a miss here is repaired later
    // and is never fatal to the signup. funnel is written only when this
    // request created the contact or the funnel is edens_table, so a later
    // quiz signup cannot demote a homeschool lead's funnel value.
    try {
      const props: ContactProperties = {};
      if (createdContactNow || entry_funnel === 'edens_table') props.funnel = entry_funnel;
      if (entry_funnel === 'edens_table' && (source === 'sprouts_magnet' || source === 'seedlings_magnet')) {
        const band = source === 'sprouts_magnet' ? 'sprouts' : 'seedlings';
        const otherBand = band === 'sprouts' ? 'seedlings' : 'sprouts';
        // A both-band family has magnet rows for both bands; the row for THIS
        // band was just enqueued above, so only the other band is checked.
        const otherRes = await fetch(
          `${SUPABASE_URL}/rest/v1/magnet_email_queue?recipient_email=eq.${encodeURIComponent(normalizedEmail)}&band=eq.${otherBand}&select=id&limit=1`,
          {
            headers: {
              apikey: SUPABASE_SERVICE_ROLE_KEY!,
              Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            },
          },
        );
        const otherRows = otherRes.ok ? await otherRes.json().catch(() => []) : [];
        props.band = Array.isArray(otherRows) && otherRows.length > 0 ? 'both' : band;
      }
      if (source === 'constitution_assessment') props.quiz_status = 'completed';
      const propWrite = await setContactProperties(normalizedEmail, props, {
        firstName: firstNameSafe,
        createIfMissing: false,
      });
      if (!propWrite.ok) {
        console.warn('Resend contact properties write failed:', propWrite.status, propWrite.error);
      }
    } catch (propErr) {
      console.warn('Resend contact properties exception:', String(propErr));
    }

    // ── Meta Conversions API (server-side Lead) ──
    // Dormant until META_CAPI_ACCESS_TOKEN is set as an EF secret. Deduped
    // against the client Pixel Lead via the shared fbEventId. Wrapped so a Meta
    // outage can never fail a signup.
    // Consent-gated to stay symmetric with the client Pixel (Lock #81): the
    // browser Pixel only fires on cookie-banner Accept, so the server Lead must
    // too. The frontend sends marketingConsent=true only when the visitor
    // granted marketing consent; absent/false means no server-side tracking.
    if (marketingConsent === true) {
      await sendMetaCapiLead({
        email: normalizedEmail,
        eventId: typeof fbEventId === 'string' ? fbEventId : undefined,
        sourceUrl: source_url ?? null,
        headers: req.headers,
      });
    }

    return json(200, {
      success: true,
      waitlist_id: waitlistId,
      entry_funnel,
      resend_contact_id: resendContactId,
      welcome_email_sent: welcomeSent,
      message: "You're on the list. Check your inbox.",
    });
  } catch (err) {
    const unhandledMessage = err instanceof Error ? err.message : String(err);
    const unhandledStack = err instanceof Error ? err.stack : undefined;
    console.error('Unhandled error:', unhandledMessage, unhandledStack);
    // The raw message stays in the log; anonymous callers get the generic line.
    return json(500, { error: 'Something went wrong. Please try again.' });
  }
});

// ── Helpers ──

// Detect a definitely-undeliverable / mistyped email domain. Returns a suggested
// correction, or null if the domain looks fine. Conservative: only flags
// guaranteed-bad domains (dead TLDs, single-domain providers on the wrong TLD)
// so it never hard-blocks an unusual-but-valid address. Mirrors src/lib/emailTypos.ts.
// Structural deliverability check, run BEFORE detectEmailTypo.
//
// detectEmailTypo deliberately returns null when the domain has no dot, and the
// caller read that as "address is fine". That hole let six undeliverable
// addresses into the July 2026 launch sequence, each failing on all six sends:
// four with no dot in the domain (gmail, hotmail), one with a mangled TLD run
// together (hotmailcom, gmailc), and one whose local part ended in a dot.
// A domain with no dot cannot receive mail, so it is rejected outright.
// Mirrors hasDeliverableShape in src/lib/emailTypos.ts.
function hasDeliverableShape(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!/^[^\s@]+$/.test(local)) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[^\s@.]+(\.[^\s@.]+)+$/.test(domain)) return false;
  return domain.slice(domain.lastIndexOf('.') + 1).length >= 2;
}

function detectEmailTypo(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).toLowerCase();
  if (!domain.includes('.') || domain.endsWith('.')) return null;
  const parts = domain.split('.');
  const ccSld = new Set(['com.au', 'co.uk', 'co.nz', 'com.br', 'co.za', 'com.mx', 'co.in', 'com.sg']);
  let tld: string;
  let sld: string;
  if (parts.length >= 3 && ccSld.has(parts.slice(-2).join('.'))) {
    tld = parts.slice(-2).join('.');
    sld = parts[parts.length - 3];
  } else {
    tld = parts[parts.length - 1];
    sld = parts[parts.length - 2];
  }
  const providerCanonical: Record<string, string> = { gmail: 'gmail.com', googlemail: 'googlemail.com', icloud: 'icloud.com', aol: 'aol.com' };
  if (providerCanonical[sld] && domain !== providerCanonical[sld]) return `${local}@${providerCanonical[sld]}`;
  const badTld: Record<string, string> = { con: 'com', cm: 'com', cmo: 'com', ocm: 'com', vom: 'com', xom: 'com', coom: 'com', comm: 'com', comn: 'com', cim: 'com', clm: 'com', ner: 'net', nett: 'net', ogr: 'org', orgg: 'org' };
  if (badTld[tld]) return `${local}@${sld}.${badTld[tld]}`;
  return null;
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Insert a waitlist_signups row; on (email, entry_funnel) conflict return
// the existing row. Returns null on unexpected failure.
//
// 2026-11-12 (area 5 F4): one retry for a gateway 502/503/504 or a network
// failure (_shared/signup-safety.ts insertOrFetchWithRetry). Repeating the INSERT
// is safe because of UNIQUE (email, entry_funnel): a first try that did commit
// makes the repeat answer 409, and the existing row is looked up. The caller
// emails the founder when this still returns null.
async function waitlistUpsert(row: {
  email: string;
  first_name: string;
  entry_funnel: EntryFunnel;
  source: string | null;
  source_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  consents: Record<string, unknown>;
}): Promise<{ id: string; resend_contact_id: string | null; created: boolean } | null> {
  // Audit sec 5 fix 2 (2026-11-30): `created` is true when the INSERT itself answered with the row, false
  // when the row was found after a 409 (already on this list). One rare case reads false wrongly: a first
  // try that committed but answered 502, whose retry then meets its own row. signup_events notes it as
  // "already on the list"; nothing else reads the flag.
  let created = false;
  const found = await insertOrFetchWithRetry(
    async () => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/waitlist_signups?select=id,resend_contact_id`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_SERVICE_ROLE_KEY!,
          'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation',
        },
        body: JSON.stringify(row),
      });
      created = res.ok;
      return res;
    },
    () =>
      fetch(
        `${SUPABASE_URL}/rest/v1/waitlist_signups?email=eq.${encodeURIComponent(row.email)}&entry_funnel=eq.${row.entry_funnel}&select=id,resend_contact_id&limit=1`,
        {
          headers: {
            'apikey': SUPABASE_SERVICE_ROLE_KEY!,
            'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
          },
        },
      ),
  );
  return found ? { ...found, created } : null;
}

async function waitlistMarkSyncedById(id: string, resendContactId: string): Promise<void> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/waitlist_signups?id=eq.${id}`,
    {
      method: 'PATCH',
      headers: {
        'apikey': SUPABASE_SERVICE_ROLE_KEY!,
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        resend_contact_id: resendContactId,
        resend_synced_at: new Date().toISOString(),
      }),
    }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`PATCH by id failed: ${res.status} ${txt}`);
  }
}

async function waitlistMarkSyncedByFunnel(
  email: string,
  funnel: EntryFunnel,
  resendContactId: string,
): Promise<void> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/waitlist_signups?email=eq.${encodeURIComponent(email)}&entry_funnel=eq.${funnel}`,
    {
      method: 'PATCH',
      headers: {
        'apikey': SUPABASE_SERVICE_ROLE_KEY!,
        'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        resend_contact_id: resendContactId,
        resend_synced_at: new Date().toISOString(),
      }),
    }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`PATCH by funnel failed: ${res.status} ${txt}`);
  }
}

/** (2026-11-18, area 11 T3) First-touch attribution on a funnel row the quiz trigger owns (signup-attribution.ts). */
async function waitlistFillAttributionByFunnel(
  email: string,
  funnel: EntryFunnel,
  attribution: SignupAttribution,
): Promise<void> {
  const patch = attributionPatch(attribution);
  if (!Object.keys(patch).length) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/waitlist_signups?${attributionFillFilter(email, funnel)}`, {
    method: 'PATCH',
    headers: {
      'apikey': SUPABASE_SERVICE_ROLE_KEY!,
      'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY!}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal',
    },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`attribution PATCH by funnel failed: ${res.status} ${txt}`);
  }
}
