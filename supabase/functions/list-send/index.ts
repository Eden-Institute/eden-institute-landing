// supabase/functions/list-send/index.ts
//
// Our own sender for the list emails (Fridays and one-offs), replacing Resend Broadcasts so the $40
// Marketing plan can end (2026-12-23, Camila: "Yes, build it now"). Same approved email files, same
// audiences (public.broadcast_audience), sent through Resend's ordinary /emails/batch on the $20 plan.
//
// What changed against a Broadcast:
//   - The list is read the minute the email starts, so there is no segment to stage or refresh.
//   - The unsubscribe link and the inbox one-click button are ours (list 'homeschool'), so leaving is
//     saved in Postgres at once. Choices already made on Resend's topic page are still honored.
//   - 2026-12-23: the weekly herb activity (audience + topic 'herb_activity') is a list of its own: read from its
//     own sign-ups, signed with its own unsubscribe list, never a Friday audience (_shared/list-send-plan.ts).
//   - Opens and clicks land in public.email_events under the email's campaign tag.
//
// Modes (POST JSON, service role only; verify_jwt pinned true in supabase/config.toml):
//   create   { name, subject, html, campaign, content, audience, topic }  save or replace a DRAFT. Sends nothing.
//   proof    { id }        send the draft to the founder only, exactly as a family would get it.
//   schedule { id, confirm_name, scheduled_at }
//            the only call that leads to families being mailed. Refused unless this exact HTML was proofed,
//            the name is typed exactly, and Resend holds no Broadcast of that name or due within a day of it.
//   cancel   { id, confirm_name }   back to draft before it starts; stops what is left once it has.
//   resume   { id, confirm_name }   carry on with a held email after the reason is fixed.
//   skip     { id, confirm_name, email }   leave one person out of a held email (an address Resend rejects), then resume.
//   status   {}            read-only: every email with its counts.
//   optouts  {}            read-only: anyone Resend has as unsubscribed who is still in the 'everyone' audience.
//   run_due  {}            every 15 minutes from api/cron/send-list-emails: start what is due and send batches.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { BROADCAST_AUDIENCES, checkBroadcastHtml } from '../_shared/broadcast-stage-plan.ts';
import { applyUnsub } from '../_shared/email-unsubscribe.ts';
import { tagEmailHtml } from '../_shared/email-utm.ts';
import { resolveFounderEmail } from '../_shared/founder-identity.ts';
import {
  audienceTopicProblem, batchKey, batchOutcome, broadcastClash, checkSendAt, fillName, HERB_AUDIENCE, isListAudience, isListTopic, leftoverProblem, listForAudience, sendTags, TOPIC_IDS,
  useOwnUnsubscribe,
} from '../_shared/list-send-plan.ts';
import { isServiceRoleRequest, serviceRoleRequired } from '../_shared/require-service-role.ts';

const API = 'https://api.resend.com';
const SEND_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const READ_KEY = Deno.env.get('RESEND_CONTACTS_KEY') ?? SEND_KEY; // the send key cannot list Broadcasts or contacts
const FROM = 'Camila at The Eden Institute <hello@edeninstitute.health>';
const REPLY_TO = 'hello@edeninstitute.health';
const RUN_BUDGET_MS = 15_000; // the Vercel route must answer within about 25 s; the next run carries on
const PARALLEL = 3; // of Resend's 10 requests a second, shared with every other email we send
const CALL_TIMEOUT_MS = 8_000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const db = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Row = Record<string, unknown>;
interface ListSend {
  id: string; name: string; subject: string; html: string; html_sha256: string; campaign: string; content: string;
  audience: string; topic: string; topic_id: string; status: string; proofed_sha256: string | null;
  scheduled_at: string | null; held_reason: string | null;
}
interface Person { batch_no?: number; refusals?: number; email: string; first_name: string | null }

async function call(path: string, key: string, init: RequestInit = {}): Promise<{ status: number; body: Row }> {
  try {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    const text = await res.text();
    let body: Row = {};
    try { body = JSON.parse(text) as Row; } catch { body = { message: text.slice(0, 200) }; }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: { name: 'no_answer', message: errText(e) } };
  }
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
// The proof covers who gets it as well as what it says: changing any of these needs a new proof.
const fingerprint = (subject: string, audience: string, topic: string, html: string) => sha256([subject, audience, topic, html].join('\n'));

/** One person's finished email. Throws rather than let a leftover placeholder reach a family. */
async function render(s: ListSend, p: Person): Promise<Row> {
  const subject = fillName(s.subject, p.first_name, false);
  // 2026-12-23: signed with the email's OWN list (herb activity or homeschool), so its unsubscribe leaves only that one.
  const { html, headers } = await applyUnsub(useOwnUnsubscribe(fillName(s.html, p.first_name, true)), p.email, listForAudience(s.audience));
  const problem = leftoverProblem(subject, html);
  if (problem) throw new Error(problem);
  return { from: FROM, to: [p.email], reply_to: REPLY_TO, subject, html, headers, tags: sendTags(s.campaign, s.content) };
}

// deno-lint-ignore no-explicit-any
type Db = any;
async function rpc<T>(d: Db, fn: string, args: Row): Promise<T> {
  const { data, error } = await d.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}
async function byId(d: Db, id: unknown): Promise<ListSend | null> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await d.from('list_sends').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as ListSend | null;
}
/** Change a send only if it is still in one of the expected states. */
async function move(d: Db, id: string, from: string[], patch: Row): Promise<boolean> {
  const { data, error } = await d.from('list_sends').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id).in('status', from).select('id');
  if (error) throw new Error(error.message);
  return (data ?? []).length === 1;
}

/** Tell the founder, at most once per email, reason and 6 hours. */
async function alertFounder(lines: string[], key: string): Promise<string> {
  const { email } = await resolveFounderEmail();
  const r = await call('/emails', SEND_KEY, {
    method: 'POST',
    headers: { 'Idempotency-Key': `list-send/alert/${Math.floor(Date.now() / 21_600_000)}/${key}` },
    body: JSON.stringify({
      from: FROM, to: email, subject: 'Eden alert: a list email needs a look',
      text: [...lines, '', 'Ask Claude to check the list-send function.'].join('\n'),
    }),
  });
  return r.status >= 200 && r.status < 300 ? 'sent' : r.status === 409 ? 'already' : `failed ${r.status}`;
}

async function hold(d: Db, s: ListSend, reason: string): Promise<void> {
  await move(d, s.id, ['scheduled', 'sending'], { status: 'held', held_reason: reason.slice(0, 500) });
}

/** Send one claimed batch. Returns 'stop' when the whole email must not go on right now. */
async function sendBatch(d: Db, s: ListSend, people: Person[]): Promise<'ok' | 'stop'> {
  const batch = Number(people[0].batch_no);
  const settle = (result: string, ids: string[], error: string | null) =>
    rpc(d, 'list_send_settle', { p_send: s.id, p_batch: batch, p_result: result, p_ids: ids, p_error: error });
  let payload: Row[];
  try {
    payload = await Promise.all(people.map((p) => render(s, p)));
  } catch (e) {
    await settle('refused', [], errText(e));
    await hold(d, s, `an email could not be finished: ${errText(e)}`);
    return 'stop';
  }
  const r = await call('/emails/batch', SEND_KEY, {
    method: 'POST', headers: { 'Idempotency-Key': batchKey(s.id, batch, Number(people[0].refusals ?? 0)) }, body: JSON.stringify(payload),
  });
  const why = `${r.status} ${String(r.body.name ?? '')} ${String(r.body.message ?? '')}`.trim().slice(0, 300);
  const outcome = batchOutcome(r.status, String(r.body.name ?? ''));
  if (outcome === 'sent') {
    const ids = ((r.body.data ?? []) as Array<{ id?: string }>).map((x) => String(x.id ?? ''));
    await settle('sent', ids, null);
    return 'ok';
  }
  if (outcome === 'hold') {
    // A 409 means the key was used before, so the batch may have gone out: it keeps its key. Anything else did not send.
    await settle(r.status === 409 ? 'retry' : 'refused', [], why);
    await hold(d, s, `Resend refused it: ${why}`);
    return 'stop';
  }
  await settle(outcome, [], why);
  return 'stop'; // give Resend a rest; the next run picks this batch up again
}

async function runDue(d: Db) {
  const started = Date.now();
  const report: Row[] = [];
  const { data, error } = await d.from('list_sends').select('*').in('status', ['scheduled', 'sending', 'held'])
    .order('scheduled_at');
  if (error) throw new Error(error.message);
  for (const s of (data ?? []) as ListSend[]) {
    const due = Date.parse(s.scheduled_at ?? '');
    if (s.status !== 'held' && !(due <= Date.now())) continue;
    const item: Row = { name: s.name };
    report.push(item);
    try {
      let status: string | null = s.status;
      if (status === 'scheduled') {
        const clash = broadcastClash(await readAll('/broadcasts'), s.name, due);
        if (clash) {
          await hold(d, s, clash);
          status = 'held';
        }
      }
      if (status === 'scheduled') status = await rpc<string | null>(d, 'list_send_start', { p_send: s.id });
      if (status === 'sending' && due < Date.now() - 12 * 3_600_000) {
        await hold(d, s, 'it was still going 12 hours after its time');
        status = 'held';
      }
      while (status === 'sending' && Date.now() - started < RUN_BUDGET_MS) {
        const round = (await Promise.all(Array.from({ length: PARALLEL }, async () => {
          const people = await rpc<Person[]>(d, 'list_send_claim', { p_send: s.id });
          return people.length ? await sendBatch(d, s, people) : 'none';
        })));
        if (round.includes('stop') || round.every((x) => x === 'none')) break;
        await sleep(400);
      }
      await rpc(d, 'list_send_finish', { p_send: s.id });
      const now = await byId(d, s.id);
      const { data: bad } = await d.from('list_send_batches').select('batch_no').eq('send_id', s.id).eq('status', 'unknown');
      const { data: slow } = await d.from('list_send_batches').select('batch_no, last_error').eq('send_id', s.id)
        .in('status', ['pending', 'sending']).not('last_error', 'is', null);
      Object.assign(item, { status: now?.status, held_reason: now?.held_reason, unknown_batches: (bad ?? []).length });
      if (now?.status === 'held') {
        item.alert = await alertFounder([`"${s.name}" is on hold because ${now.held_reason}.`, 'Nobody else gets it until it is resumed or canceled.'], `${s.id}/held`);
      } else if ((bad ?? []).length) {
        item.alert = await alertFounder([`"${s.name}": ${(bad ?? []).length} group(s) of up to 100 may not have gone out. They will not be sent again, so nobody gets it twice.`], `${s.id}/unknown`);
      } else if ((slow ?? []).length && due < Date.now() - 3_600_000) {
        item.alert = await alertFounder([`"${s.name}" is going out slowly: ${slow[0].last_error}. It keeps trying every 15 minutes.`], `${s.id}/slow`);
      }
    } catch (e) {
      item.error = errText(e);
      item.alert = await alertFounder([`"${s.name}" hit a problem: ${errText(e)}.`, 'It tries again in 15 minutes.'], `${s.id}/error`);
    }
  }
  return report;
}

/** Every page of a Resend list, or a thrown error: a partial read must never pass as "all clear". */
async function readAll(path: string): Promise<Row[]> {
  const out: Row[] = [];
  let after = '';
  for (let page = 0; page < 200; page++) {
    const r = await call(`${path}?limit=100${after ? `&after=${after}` : ''}`, READ_KEY);
    if (r.status === 429) { await sleep(1500); continue; }
    if (r.status !== 200 || !Array.isArray(r.body.data)) throw new Error(`GET ${path} ${r.status}`);
    const rows = r.body.data as Row[];
    out.push(...rows);
    if (r.body.has_more !== true || !rows.length) return out;
    after = String(rows[rows.length - 1].id);
    await sleep(150);
  }
  throw new Error(`GET ${path}: too many pages`);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!isServiceRoleRequest(req)) return serviceRoleRequired(cors);
  if (!SEND_KEY) return json({ error: 'RESEND_API_KEY missing' }, 503);
  let body: Row;
  try { body = (await req.json()) as Row; } catch { return json({ error: 'invalid JSON body' }, 400); }
  const mode = body.mode;
  const d = db();

  try {
    if (mode === 'run_due') {
      const report = await runDue(d);
      console.log('list-send run_due', JSON.stringify(report));
      return json({ mode, report }, report.some((r) => r.error || r.alert) ? 500 : 200);
    }

    if (mode === 'status') {
      const { data, error } = await d.from('list_sends')
        .select('id, name, subject, audience, topic, status, html_sha256, proofed_sha256, scheduled_at, started_at, finished_at, expected_count, recipient_count, held_reason')
        .order('scheduled_at', { ascending: false, nullsFirst: true });
      if (error) throw new Error(error.message);
      const totals = new Map((await rpc<Row[]>(d, 'list_send_totals', {})).map((t) => [t.send_id, t]));
      return json({ mode, checked_at: new Date().toISOString(), sends: (data ?? []).map((s: Row) => ({ ...s, totals: totals.get(s.id) ?? null })) });
    }

    if (mode === 'optouts') {
      const gone = (await readAll('/contacts')).filter((c) => c.unsubscribed === true).map((c) => String(c.email ?? '').trim().toLowerCase());
      const { email: founder } = await resolveFounderEmail();
      const still: string[] = [];
      for (let i = 0; i < gone.length; i += 100) {
        // Read the audience once per 100 through the filter, so PostgREST's 1,000-row cap never hides anyone.
        const { data, error } = await d.rpc('list_send_audience', { p_audience: 'everyone', p_topic_id: '' }).in('email', gone.slice(i, i + 100));
        if (error) throw new Error(error.message);
        still.push(...((data ?? []) as Person[]).map((p) => p.email).filter((e) => e !== founder));
      }
      return json({ mode, unsubscribed_in_resend: gone.length, still_in_audience: still });
    }

    if (mode === 'create') {
      const text = (k: string, max: number) => (typeof body[k] === 'string' && (body[k] as string).trim().length <= max ? (body[k] as string).trim() : '');
      const name = text('name', 120), subject = text('subject', 300), campaign = text('campaign', 120), content = text('content', 120);
      if (!name || !subject || !campaign || !content) return json({ error: 'name, subject, campaign and content required' }, 400);
      if (/—/.test(subject)) return json({ error: 'subject contains an em dash' }, 400);
      if (!isListAudience(body.audience)) return json({ error: `audience must be one of ${[...BROADCAST_AUDIENCES.filter(isListAudience), HERB_AUDIENCE].join(', ')}` }, 400);
      if (!isListTopic(body.topic)) return json({ error: `topic must be one of ${Object.keys(TOPIC_IDS).join(', ')}` }, 400);
      const pairing = audienceTopicProblem(body.audience, body.topic);
      if (pairing) return json({ error: pairing }, 400);
      const problem = checkBroadcastHtml(body.html);
      if (problem) return json({ error: problem }, 400);
      const html = tagEmailHtml(String(body.html), { medium: 'newsletter', content, campaign });
      const row = {
        name, subject, html, html_sha256: await fingerprint(subject, body.audience, body.topic, html), campaign, content,
        audience: body.audience, topic: body.topic, topic_id: TOPIC_IDS[body.topic],
      };
      try { await render({ ...row, id: '' } as ListSend, { email: 'check@example.com', first_name: null }); } catch (e) { return json({ error: errText(e) }, 400); }
      const { data: old, error: readErr } = await d.from('list_sends').select('id, status').eq('name', name).maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (old) {
        if (!(await move(d, old.id, ['draft'], row))) return json({ error: `"${name}" is ${old.status}, not a draft` }, 409);
        return json({ mode, id: old.id, action: 'updated', html_sha256: row.html_sha256 });
      }
      const { data: made, error } = await d.from('list_sends').insert(row).select('id').single();
      if (error) throw new Error(error.message);
      return json({ mode, id: made.id, action: 'created', html_sha256: row.html_sha256 });
    }

    const s = await byId(d, body.id);
    if (['proof', 'schedule', 'cancel', 'resume', 'skip'].includes(String(mode)) && !s) return json({ error: 'no list email with that id' }, 404);

    if (mode === 'proof' && s) {
      const { email } = await resolveFounderEmail();
      const r = await call('/emails', SEND_KEY, { method: 'POST', body: JSON.stringify({
        ...await render(s, { email, first_name: 'Camila' }),
        tags: [{ name: 'campaign', value: 'founder_proof' }], // her own opens never count as a family's
      }) });
      if (r.status < 200 || r.status >= 300) return json({ error: 'Resend refused the proof', status: r.status, body: r.body }, 502);
      const { error } = await d.from('list_sends').update({ proofed_sha256: s.html_sha256, proofed_at: new Date().toISOString() })
        .eq('id', s.id).eq('html_sha256', s.html_sha256);
      if (error) throw new Error(error.message);
      return json({ mode, sent: true, to: email, resend_id: r.body.id ?? null, html_sha256: s.html_sha256 });
    }

    if (['schedule', 'cancel', 'resume', 'skip'].includes(String(mode)) && s && body.confirm_name !== s.name) {
      return json({ error: "confirm_name must be the email's exact name", name: s.name }, 400);
    }

    if (mode === 'schedule' && s) {
      const when = checkSendAt(body.scheduled_at, Date.now());
      if ('error' in when) return json({ error: when.error }, 400);
      if (s.status !== 'draft') return json({ error: `it is ${s.status}, not a draft` }, 409);
      if (s.proofed_sha256 !== s.html_sha256) return json({ error: 'this version has not been proofed to the founder yet' }, 409);
      // Families must never get the same email from both senders.
      const clash = broadcastClash(await readAll('/broadcasts'), s.name, Date.parse(when.iso));
      if (clash) return json({ error: clash }, 409);
      const n = await rpc<number>(d, 'list_send_count', { p_audience: s.audience, p_topic_id: s.topic_id });
      if (n < 1) return json({ error: 'its list is empty' }, 409);
      const { data, error } = await d.from('list_sends')
        .update({ status: 'scheduled', scheduled_at: when.iso, expected_count: n, held_reason: null, updated_at: new Date().toISOString() })
        .eq('id', s.id).eq('status', 'draft').eq('html_sha256', s.html_sha256).select('id');
      if (error) throw new Error(error.message);
      if ((data ?? []).length !== 1) return json({ error: 'it changed while scheduling; read it again' }, 409);
      return json({ mode, id: s.id, name: s.name, scheduled_at: when.iso, people_now: n });
    }

    if (mode === 'cancel' && s) {
      const { count, error } = await d.from('list_send_recipients').select('email', { count: 'exact', head: true }).eq('send_id', s.id);
      if (error) throw new Error(error.message);
      const fresh = !count;
      const ok = fresh
        ? await move(d, s.id, ['scheduled', 'held'], { status: 'draft', scheduled_at: null, held_reason: null })
        : await move(d, s.id, ['sending', 'held'], { status: 'canceled', held_reason: 'canceled partway' });
      return ok ? json({ mode, id: s.id, status: fresh ? 'draft' : 'canceled' }) : json({ error: `it is ${s.status}; nothing to cancel` }, 409);
    }

    if (mode === 'resume' && s) {
      const { count, error } = await d.from('list_send_recipients').select('email', { count: 'exact', head: true }).eq('send_id', s.id);
      if (error) throw new Error(error.message);
      if (!count) return json({ error: 'it never started; cancel it, then schedule it again' }, 409);
      // A resumed email gets a new 12-hour window from now.
      const ok = await move(d, s.id, ['held'], { status: 'sending', held_reason: null, scheduled_at: new Date().toISOString() });
      return ok ? json({ mode, id: s.id, status: 'sending' }) : json({ error: `it is ${s.status}, not held` }, 409);
    }

    if (mode === 'skip' && s) {
      if (typeof body.email !== 'string') return json({ error: 'email required' }, 400);
      const ok = await rpc<boolean>(d, 'list_send_skip', { p_send: s.id, p_email: body.email });
      return ok ? json({ mode, id: s.id, skipped: true }) : json({ error: 'nothing skipped: the email must be on hold and that person still waiting' }, 409);
    }

    return json({ error: 'mode must be create, proof, schedule, cancel, resume, skip, status, optouts or run_due' }, 400);
  } catch (e) {
    console.error('list-send error', mode, errText(e));
    if (mode === 'run_due') await alertFounder([`The list email sender could not run: ${errText(e)}.`], 'run').catch(() => {});
    return json({ error: errText(e) }, 500);
  }
});
