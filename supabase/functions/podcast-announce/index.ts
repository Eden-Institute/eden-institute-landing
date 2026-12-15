// podcast-announce — email the podcast list (entry_funnel 'podcast'), one show at a time.
//
// Punch #307. The podcast welcome email promises "You'll be the first to hear when the
// first episode goes live", and nothing else can reach this list: list-announce is hard
// filtered to entry_funnel 'edens_table' and founder-broadcast mails buyers only.
//
// A SEPARATE FUNCTION ON PURPOSE, not a funnel switch on list-announce. list-announce
// hard-codes one Eden campaign as its idempotency key and config.toml calls it the most
// dangerous function in the project by blast radius. Keeping the podcast rail apart
// means nothing done here can ever mail the Eden list, and vice versa.
//
// Modes (POST JSON { mode, ... }), identical in shape to list-announce:
//   preview → recipient count, sample addresses, and (when a campaign is loaded) the
//             rendered HTML for "Sarah". Sends nothing. Always run this first.
//   test    → send ONE copy to an explicit `to`. Not logged, repeatable while proofing.
//             With no campaign loaded it sends a clearly labelled internal rail check.
//   send    → send to the next `batch` recipients; REQUIRES `confirm_campaign` equal to
//             the campaign key preview returned (type-to-confirm). Loop until remaining
//             is 0. With no campaign loaded it answers 409 and sends nothing.
//
// TWO SHOWS (2026-12-15, Camila: "A, use podcast-announce"): every campaign names its show (ttt or ccp). Its
// recipients are only the sign-ups that asked for that show (waitlist_signups.source, _shared/podcast-shows.ts
// showsFromSource), and it goes out in that show's masthead and sender. Every request names the campaign key:
//   { mode: 'preview' }                      counts per show and the loaded keys, sends nothing.
//   { mode: 'preview', campaign }            that campaign's recipients and its HTML for "Sarah".
//   { mode: 'test', to, campaign? }          one copy (no campaign = the internal rail check).
//   { mode: 'send', campaign, confirm_campaign, batch? }  refused before the campaign's sendFrom time.
//
// LOADING A CAMPAIGN: add it to CAMPAIGNS below (see _shared/podcast-email-templates.ts), merge, deploy, then
// preview, test, send. The copy
// lives in source on purpose, as in list-announce: it is reviewed in a PR, and a new key
// is the only thing that makes a new send. validatePodcastCampaign runs first; a
// campaign that fails it (em dash, non-https link, no named approval, bad key) cannot
// render, test or send.
//
// SUPPRESSION: see recipients.ts. Global bounces/complaints on ANY list, plus
// email_list_unsubscribes WHERE list is 'podcast' or the show's own list (podcastOptOutLists), plus this campaign's send log.
//
// IDEMPOTENCY: founders_send_log (campaign, email) is claimed BEFORE each send, so a
// crash drops at most one email instead of re-mailing from the crash point. A transient
// failure (429 or 5xx) releases the claim so a later batch retries it. A permanent 4xx
// (for example a malformed address Resend rejects with 422) KEEPS the claim, so the same
// dead address is not retried in every batch (the known list-announce flaw).
//
// Gate: service role only, verify_jwt = true in config.toml. Nothing in a browser should
// ever be one request away from mailing a whole list.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { applyUnsub, type EmailList, PODCAST_SHOW_LIST, podcastOptOutLists } from '../_shared/email-unsubscribe.ts';
import { tagEmailHtml } from '../_shared/email-utm.ts';
import { isServiceRoleRequest } from '../_shared/require-service-role.ts';
import { checkCampaignConfirm } from '../_shared/send-confirm.ts';
import {
  buildPodcastBroadcastEmail,
  podcastShell,
  type PodcastCampaign,
  validatePodcastCampaign,
} from '../_shared/podcast-email-templates.ts';
import { CCP_SENDER, type PodcastShow } from '../_shared/podcast-shows.ts';
import { normalizeEmail, selectPodcastRecipients, type Recipient, type SignupRow } from './recipients.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';

// Each show's sender is the same name as its welcome email, so a subscriber sees one name.
const FROM: Record<PodcastShow, string> = {
  ttt: 'Tales & Table Talk <hello@edeninstitute.health>',
  ccp: CCP_SENDER,
};
const REPLY_TO = 'hello@edeninstitute.health';

interface Loaded {
  campaign: PodcastCampaign & { show: PodcastShow };
  /** ISO time before which `send` refuses, so a launch email cannot go out before its episode. */
  sendFrom: string;
}

// The launch emails, approved by Camila 2026-12-15 12:48 CT on the review page (each "Looks good", send times
// kept, the printable paragraph kept). Rendered and proofed 12/14 (scripts/email_proofs/2026-12-14_podcast_launch).
// Before each send: the episode is live on /podcasts (and the Episode 1 printable, for the TTT launch).
const APPROVED = 'Camila 2026-12-15 (review page: Looks good)';
const CAMPAIGNS: Loaded[] = [
  {
    sendFrom: '2027-01-04T15:00:00Z', // Mon Jan 4, 9:00 AM CT
    campaign: {
      key: 'podcast_ttt_ep1_launch_2027_01',
      show: 'ttt',
      subject: 'Episode 1 is here: Seven Chairs and a Dog',
      preheader: 'Seven name cards, a jar of lavender, and one very hungry dog.',
      paragraphs: [
        "It's here! The first episode of Tales and Table Talk is out today, and I promised you'd be the first to hear.",
        "It's called Seven Chairs and a Dog. Gracie gets to set the supper table all by herself for the first time, so she cuts name cards out of an old cereal box. She even makes one for Bear, the family dog. Bear eats it.",
        'After the story, my girls talk about what they just heard. The whole thing runs about 23 minutes, so it fits in the car or while somebody colors at the table.',
        "There's a printable to go with it on the same page: a sheet for K-2, a sheet for grades 3 to 5, and 13 question cards. Cut the cards out, drop them in a jar, and pull one at supper.",
        'A new story comes out every other Monday. The next one is January 18.',
      ],
      button: { label: 'Listen to episode 1', url: 'https://edeninstitute.health/podcasts#ttt' },
      approvedBy: APPROVED,
    },
  },
  {
    sendFrom: '2027-01-11T15:00:00Z', // Mon Jan 11, 9:00 AM CT
    campaign: {
      key: 'podcast_ttt_ep1_note_2027_01',
      show: 'ttt',
      subject: 'Who sits where at your table?',
      preheader: 'One question to ask at supper tonight.',
      paragraphs: [
        "Last week Gracie counted the chairs at the Edens' table four times, and she got seven every time.",
        "So here's one to ask your kids at supper tonight: how many chairs are at our table, and who sits in each one? Then let them make the name cards. An old cereal box works great.",
        'The next story is called Why Am I So Loud? It comes out Monday, January 18. If your kids drew their guess about why God made Gracie loud on purpose, they can check it against that one.',
        "I'd love to know what your kids thought of the first one. What was their favorite part? Hit reply and tell me. It comes straight to me.",
      ],
      button: { label: 'Listen to episode 1', url: 'https://edeninstitute.health/podcasts#ttt' },
      approvedBy: APPROVED,
    },
  },
  {
    sendFrom: '2027-01-04T15:00:00Z', // Mon Jan 4, 9:00 AM CT
    campaign: {
      key: 'podcast_ccp_ep1_launch_2027_01',
      show: 'ccp',
      subject: 'Episode 1 is here: Welcome to the Garden',
      preheader: 'Grab something warm. The first one is about 25 minutes.',
      paragraphs: [
        'The first episode of the Crunchy Christian Podcast is out today, just like I promised.',
        "It's called Welcome to the Garden. I walk you through the 5 Steps Back to Eden, the five steps we'll come back to all year, and I use them on something you've probably lived through: a little one who can't fall asleep.",
        "It's for you if herbs have ever felt like too much to learn. You eat the elephant one bite at a time, and we start with the first bite.",
        "A new episode comes out every Monday. Next Monday's is called Is Herbalism Biblical?",
      ],
      button: { label: 'Listen to episode 1', url: 'https://edeninstitute.health/podcasts#ccp' },
      approvedBy: APPROVED,
    },
  },
];

function findCampaign(key: unknown): Loaded | null {
  return CAMPAIGNS.find((c) => c.campaign.key === key) ?? null;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const admin = () => createClient(SUPABASE_URL, SERVICE_KEY);

// PostgREST caps every response at 1000 rows SILENTLY, so every read is paged. Getting
// this wrong does not error; it quietly mails a subset and reports success.
const PAGE = 500;

async function pagedEmails(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  label: string,
): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    const rows = (data ?? []) as Array<{ email: string | null }>;
    for (const r of rows) {
      const e = normalizeEmail(r.email);
      if (e) out.add(e);
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

async function recipients(
  db: ReturnType<typeof admin>,
  campaignKey: string | null,
  show?: PodcastShow,
): Promise<Recipient[]> {
  const podcastRows: SignupRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('waitlist_signups')
      .select('email, first_name, source, created_at')
      .eq('entry_funnel', 'podcast')
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`waitlist_signups(podcast): ${error.message}`);
    const rows = (data ?? []) as SignupRow[];
    podcastRows.push(...rows);
    if (rows.length < PAGE) break;
  }

  const globallySuppressed = await pagedEmails(
    (f, t) =>
      db.from('waitlist_signups').select('email').not('unsubscribed_at', 'is', null)
        .order('email', { ascending: true }).range(f, t),
    'waitlist_signups(unsubscribed)',
  );
  // 2026-12-15 (per-show unsubscribe): an opt-out of the old both-shows list ('podcast') OR this show's own list
  // stops this show's email, for every address including both-shows families. No show = the whole podcast list,
  // so any podcast opt-out counts.
  const optOutLists: EmailList[] = show ? podcastOptOutLists(show) : ['podcast', PODCAST_SHOW_LIST.ttt, PODCAST_SHOW_LIST.ccp];
  const podcastOptOuts = await pagedEmails(
    (f, t) =>
      db.from('email_list_unsubscribes').select('email').in('list', optOutLists)
        .order('email', { ascending: true }).range(f, t),
    `email_list_unsubscribes(${optOutLists.join(',')})`,
  );
  const alreadySent = campaignKey
    ? await pagedEmails(
      (f, t) =>
        db.from('founders_send_log').select('email').eq('campaign', campaignKey)
          .order('email', { ascending: true }).range(f, t),
      'founders_send_log',
    )
    : new Set<string>();

  // Later sign-ups for the other show live only here (waitlist_signups keeps the first source per email).
  const laterSources = new Map<string, string[]>();
  if (show) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from('signup_events').select('email, source').eq('entry_funnel', 'podcast')
        .order('created_at', { ascending: true }).range(from, from + PAGE - 1);
      if (error) throw new Error(`signup_events(podcast): ${error.message}`);
      const rows = (data ?? []) as Array<{ email: string | null; source: string | null }>;
      for (const r of rows) {
        const e = normalizeEmail(r.email);
        if (e && r.source) laterSources.set(e, [...(laterSources.get(e) ?? []), r.source]);
      }
      if (rows.length < PAGE) break;
    }
  }

  return selectPodcastRecipients({ podcastRows, globallySuppressed, podcastOptOuts, alreadySent, show, laterSources });
}

/** Internal-only check that the sender, footer and podcast unsubscribe link all work. */
function railCheckEmail(): { subject: string; html: string } {
  const para = (t: string) =>
    `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.65;color:#2A231E;margin:0 0 18px 0;">${t}</p>`;
  return {
    subject: '[Internal test] Tales & Table Talk list sender check',
    html: podcastShell(
      [
        para('This is an internal check of the Tales and Table Talk list sender.'),
        para('It went only to this address. No subscriber received it. It is not a campaign, and nothing was sent to the list.'),
      ].join('\n'),
      'Internal test: podcast list sender check',
    ),
  };
}

/** One send. Returns null on success, or { status, message } on failure. */
async function sendOne(
  to: string,
  content: { subject: string; html: string },
  key: string | null,
  show: PodcastShow,
): Promise<{ status: number; message: string } | null> {
  // 2026-12-15: signed with the show's own list, so the footer link leaves this show only and the page names it.
  const { html: unsubHtml, headers } = await applyUnsub(content.html, to, PODCAST_SHOW_LIST[show]);
  // UTM tags on every edeninstitute.health link (founder rule 2026-10-08, _shared/email-utm.ts).
  // With no campaign loaded this is the internal rail check, tagged under the function name.
  const html = tagEmailHtml(unsubHtml, {
    medium: 'newsletter',
    content: key ?? 'podcast_announce',
    campaign: key ?? 'podcast_announce',
  });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM[show], to: [to], reply_to: REPLY_TO, subject: content.subject, html, headers }),
  });
  if (res.ok) return null;
  return { status: res.status, message: (await res.text()).slice(0, 200) };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!isServiceRoleRequest(req)) return json({ error: 'forbidden' }, 403);
  if (!RESEND_API_KEY) return json({ error: 'RESEND_API_KEY missing' }, 503);

  let payload: { mode?: string; to?: string; batch?: number; campaign?: unknown; confirm_campaign?: unknown };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'invalid JSON body' }, 400);
  }

  const mode = payload.mode ?? 'preview';
  // Every loaded campaign must pass, so it is impossible to proof or send copy that breaks the rules.
  const campaignErrors = CAMPAIGNS.flatMap((c) => validatePodcastCampaign(c.campaign).map((e) => `${c.campaign.key}: ${e}`));
  if (new Set(CAMPAIGNS.map((c) => c.campaign.key)).size !== CAMPAIGNS.length) campaignErrors.push('two campaigns share a key');
  if (campaignErrors.length) {
    return json({ mode, error: 'campaign failed validation', campaign_errors: campaignErrors }, 422);
  }
  const named = payload.campaign === undefined || payload.campaign === null || payload.campaign === ''
    ? null
    : findCampaign(payload.campaign);
  if (payload.campaign && !named) {
    return json({ mode, error: `unknown campaign; loaded: ${CAMPAIGNS.map((c) => c.campaign.key).join(', ')}` }, 400);
  }
  const db = admin();

  try {
    if (mode === 'preview') {
      if (!named) {
        const all = await recipients(db, null);
        const byShow = {
          ttt: (await recipients(db, null, 'ttt')).length,
          ccp: (await recipients(db, null, 'ccp')).length,
        };
        return json({
          mode,
          campaign_loaded: false,
          loaded: CAMPAIGNS.map((c) => ({ key: c.campaign.key, show: c.campaign.show, send_from: c.sendFrom })),
          whole_list: all.length,
          by_show: byShow,
        });
      }
      const c = named.campaign;
      const list = await recipients(db, c.key, c.show);
      const rendered = buildPodcastBroadcastEmail('Sarah', c);
      return json({
        mode,
        campaign: c.key,
        campaign_loaded: true,
        show: c.show,
        from: FROM[c.show],
        send_from: named.sendFrom,
        subject: c.subject,
        approved_by: c.approvedBy,
        remaining: list.length,
        sample_recipients: list.slice(0, 5).map((r) => r.email),
        html_bytes: rendered.html.length,
        html: rendered.html,
      });
    }

    if (mode === 'test') {
      const to = (payload.to ?? '').trim();
      if (!to.includes('@')) return json({ error: 'test mode needs a valid `to`' }, 400);
      const content = named ? buildPodcastBroadcastEmail('Camila', named.campaign) : railCheckEmail();
      const err = await sendOne(to, content, named?.campaign.key ?? null, named?.campaign.show ?? 'ttt');
      return err
        ? json({ mode, to, ok: false, error: `${err.status} ${err.message}` }, 502)
        : json({ mode, to, ok: true, kind: named ? 'campaign' : 'rail_check', campaign: named?.campaign.key ?? null, subject: content.subject });
    }

    if (mode === 'send') {
      if (!named) {
        return json({ mode, sent: 0, error: 'send needs `campaign` (one of the loaded keys). Nothing was sent.' }, 409);
      }
      const c = named.campaign;
      // Type-to-confirm, checked before any recipient is read or claimed.
      const confirm = checkCampaignConfirm(payload.confirm_campaign, c.key);
      if (!confirm.ok) return json({ mode, campaign: c.key, sent: 0, error: confirm.error }, 400);
      if (Date.now() < Date.parse(named.sendFrom)) {
        return json({ mode, campaign: c.key, sent: 0, error: `too early: this campaign sends from ${named.sendFrom}` }, 409);
      }

      const batch = Math.min(Math.max(payload.batch ?? 200, 1), 400);
      const list = await recipients(db, c.key, c.show);
      const slice = list.slice(0, batch);

      let sent = 0;
      const failures: Array<{ email: string; error: string; retried_later: boolean }> = [];

      for (const r of slice) {
        // CLAIM FIRST. A 23505 means another batch already took this address.
        const { error: claimErr } = await db.from('founders_send_log').insert({ campaign: c.key, email: r.email });
        if (claimErr) {
          if (claimErr.code === '23505') continue;
          failures.push({ email: r.email, error: `claim: ${claimErr.message}`, retried_later: true });
          continue;
        }

        const err = await sendOne(r.email, buildPodcastBroadcastEmail(r.first_name, c), c.key, c.show);
        if (err) {
          const transient = err.status === 429 || err.status >= 500;
          if (transient) {
            // Release so a later batch retries. Safe: the send demonstrably failed.
            await db.from('founders_send_log').delete().eq('campaign', c.key).eq('email', r.email);
            if (err.status === 429) await new Promise((res) => setTimeout(res, 1200));
          }
          failures.push({ email: r.email, error: `${err.status} ${err.message}`, retried_later: transient });
          continue;
        }
        sent++;
        // Roughly 8 per second, well under Resend's rate limit.
        await new Promise((res) => setTimeout(res, 120));
      }

      return json({
        mode,
        campaign: c.key,
        show: c.show,
        sent,
        failed: failures.length,
        failures: failures.slice(0, 20),
        remaining: Math.max(list.length - slice.length, 0),
      });
    }

    return json({ error: `unknown mode: ${mode}` }, 400);
  } catch (e) {
    return json({ error: String(e).slice(0, 400) }, 500);
  }
});
