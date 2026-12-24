// deno test --no-lock --node-modules-dir=none --allow-env --allow-net --allow-read supabase/tests/
//
// The weekly herb activity list (2026-12-23, Camila: "Herb activity only"). Runs the real list_send migration and
// then the real herb_activity migration in an in-memory Postgres (PGlite). public.email_send_blocked is the REAL one,
// cut out of 20261117152119_returning_families_get_their_series.sql, so hard bounces, complaints and global
// unsubscribes are tested as production decides them. Only broadcast_audience is a stand-in.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PGlite } from 'npm:@electric-sql/pglite@0.3.14';

const BASE = new URL('../migrations/20261223175054_list_send.sql', import.meta.url);
const HERB = new URL('../migrations/20261224062100_list_send_herb_activity.sql', import.meta.url);
const BLOCKED = new URL('../migrations/20261117152119_returning_families_get_their_series.sql', import.meta.url);
const FOUNDER = 'founder@family.org';

async function realEmailSendBlocked(): Promise<string> {
  const sql = await Deno.readTextFile(BLOCKED);
  const m = sql.match(/create or replace function public\.email_send_blocked[\s\S]*?\$fn\$;/);
  if (!m) throw new Error('email_send_blocked not found in its migration');
  return m[0];
}

async function fresh() {
  const pg = new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create table app_settings (founder_email text);
    insert into app_settings values ('${FOUNDER}');
    create table email_topic_preferences (email text, topic_id text, subscription text);
    create table internal_testers (email text);
    create table waitlist_signups (email text, first_name text, entry_funnel text, created_at timestamptz default now() - interval '10 days',
      unsubscribed_at timestamptz, metadata jsonb);
    create table signup_events (email text, entry_funnel text, created_at timestamptz default now());
    create table email_list_unsubscribes (email text, list text, unsubscribed_at timestamptz default now());
    create table friday_people (email text, first_name text);
    create function broadcast_audience(p_audience text, p_as_of timestamptz) returns table(email text, first_name text, band text)
      language sql stable as $$ select email, first_name, null::text from friday_people where p_audience = 'everyone' $$;
  `);
  await pg.exec(await realEmailSendBlocked());
  await pg.exec(await Deno.readTextFile(BASE));
  await pg.exec(await Deno.readTextFile(HERB));
  return pg;
}
// deno-lint-ignore no-explicit-any
type Pg = any;
const one = async (pg: Pg, sql: string, args: unknown[] = []) => (await pg.query(sql, args)).rows[0];
const herbList = async (pg: Pg) =>
  (await pg.query("select email, first_name from list_send_audience('herb_activity', 'herb_activity') order by email")).rows as Array<{ email: string; first_name: string | null }>;
async function add(pg: Pg, audience: string, expected: number) {
  const topic = audience === 'herb_activity' ? 'herb_activity' : 'fridays';
  const r = await one(pg, `insert into list_sends (name, subject, html, html_sha256, campaign, content, audience, topic, topic_id, status, scheduled_at, expected_count)
    values (gen_random_uuid()::text, 's', 'h', 'x', 'c', 'c', $1, $2, $2, 'scheduled', now() - interval '1 minute', $3) returning id`, [audience, topic, expected]);
  return r.id as string;
}
const start = async (pg: Pg, id: string) => (await one(pg, 'select list_send_start($1) v', [id])).v;
const claim = async (pg: Pg, id: string) => (await pg.query('select * from list_send_claim($1)', [id])).rows as Array<{ batch_no: number; email: string }>;

const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

t('the herb list is the herb sign-ups and the founder, and nobody from the Friday list', async () => {
  const pg = await fresh();
  await pg.exec(`
    insert into friday_people values ('friday-only@family.org', 'F'), ('both@family.org', 'B');
    insert into waitlist_signups (email, first_name, entry_funnel) values
      ('Herb-Mom@Family.org ', 'Hannah', 'herb_activity'), ('both@family.org', 'Beth', 'herb_activity'),
      ('friday-only@family.org', 'F', 'edens_table'), ('both@family.org', 'Beth', 'edens_table'),
      ('pod@family.org', 'P', 'podcast'),
      ('tester@family.org', 'T', 'herb_activity'), ('us@edeninstitute.health', 'U', 'herb_activity'),
      ('qa@example.com', 'Q', 'herb_activity'), ('bad address@family.org', 'X', 'herb_activity');
    insert into internal_testers values ('tester@family.org');
  `);
  assertEquals(await herbList(pg), [
    { email: 'both@family.org', first_name: 'Beth' },
    { email: FOUNDER, first_name: 'Camila' },
    { email: 'herb-mom@family.org', first_name: 'Hannah' },
  ]);
  // And the other way round: a herb sign-up never shows up in a Friday audience.
  const friday = ((await pg.query("select email from list_send_audience('everyone', 'topic-1') order by email")).rows as Array<{ email: string }>).map((r) => r.email);
  assertEquals(friday, ['both@family.org', 'friday-only@family.org']);
  await pg.close();
});

t('leaving the herb list takes her off it only; leaving Fridays or a podcast changes nothing here', async () => {
  const pg = await fresh();
  await pg.exec(`
    insert into waitlist_signups (email, first_name, entry_funnel) values
      ('left-herb@family.org', 'A', 'herb_activity'), ('left-friday@family.org', 'B', 'herb_activity'), ('left-pod@family.org', 'C', 'herb_activity');
    insert into email_list_unsubscribes (email, list) values ('left-herb@family.org', 'herb_activity'), ('left-friday@family.org', 'homeschool'), ('left-pod@family.org', 'podcast_ttt');
  `);
  assertEquals((await herbList(pg)).map((p) => p.email), [FOUNDER, 'left-friday@family.org', 'left-pod@family.org']);
  await pg.close();
});

t('a family who left the herb list and signs up again is back; the first sign-up alone does not bring her back', async () => {
  const pg = await fresh();
  await pg.exec(`
    insert into waitlist_signups (email, first_name, entry_funnel, created_at) values ('back@family.org', 'B', 'herb_activity', now() - interval '30 days');
    insert into signup_events (email, entry_funnel, created_at) values ('back@family.org', 'herb_activity', now() - interval '30 days');
    insert into email_list_unsubscribes (email, list, unsubscribed_at) values ('back@family.org', 'herb_activity', now() - interval '5 days');
  `);
  assertEquals((await herbList(pg)).map((p) => p.email), [FOUNDER]);
  // A sign-up for something else does not count as asking for the herb email again.
  await pg.exec("insert into signup_events (email, entry_funnel, created_at) values ('back@family.org', 'edens_table', now())");
  assertEquals((await herbList(pg)).map((p) => p.email), [FOUNDER]);
  await pg.exec("insert into signup_events (email, entry_funnel, created_at) values ('back@family.org', 'herb_activity', now() - interval '1 day')");
  assertEquals((await herbList(pg)).map((p) => p.email), ['back@family.org', FOUNDER]);
  await pg.close();
});

t('a hard bounce, a complaint or a global unsubscribe keeps her off; an old Resend unsubscribe does not once she signs up again', async () => {
  const pg = await fresh();
  await pg.exec(`
    insert into waitlist_signups (email, first_name, entry_funnel, created_at, unsubscribed_at, metadata) values
      ('bounced@family.org', 'A', 'herb_activity', now() - interval '3 days', now() - interval '1 day', '{"bounce_type":"Permanent"}'),
      ('complained@family.org', 'B', 'herb_activity', now() - interval '3 days', null, '{"complaint_received":true}'),
      ('ok@family.org', 'C', 'herb_activity', now() - interval '3 days', null, null),
      -- her OTHER row carries a global unsubscribe made by hand (not a Resend one): it blocks every list
      ('global@family.org', 'D', 'herb_activity', now() - interval '3 days', null, null),
      ('global@family.org', 'D', 'edens_table', now() - interval '90 days', now() - interval '30 days', '{"resend_action":"manual"}'),
      -- a Resend unsubscribe from before she asked for the herb email: she is let back in for it
      ('came-back@family.org', 'E', 'herb_activity', now() - interval '3 days', null, null),
      ('came-back@family.org', 'E', 'edens_table', now() - interval '90 days', now() - interval '30 days', '{"resend_action":"contact.unsubscribed"}'),
      -- a Resend unsubscribe AFTER her herb sign-up still blocks
      ('left-after@family.org', 'F', 'herb_activity', now() - interval '3 days', now() - interval '1 day', '{"resend_action":"contact.unsubscribed"}');
  `);
  assertEquals((await herbList(pg)).map((p) => p.email), ['came-back@family.org', FOUNDER, 'ok@family.org']);
  await pg.close();
});

t('a herb email starts however much the list grew, and still holds when it is empty of everyone', async () => {
  const pg = await fresh();
  await pg.exec("insert into waitlist_signups (email, first_name, entry_funnel) select 'm' || g || '@family.org', 'M', 'herb_activity' from generate_series(1, 300) g");
  const id = await add(pg, 'herb_activity', 1); // scheduled when only the founder was on it
  assertEquals(await start(pg, id), 'sending');
  assertEquals(Number((await one(pg, 'select recipient_count n from list_sends where id = $1', [id])).n), 301);
  // A Friday email with the same jump is still held.
  await pg.exec("insert into friday_people select 'f' || g || '@family.org', 'F' from generate_series(1, 300) g");
  const fri = await add(pg, 'everyone', 1);
  assertEquals(await start(pg, fri), 'held');
  await pg.exec("delete from app_settings; delete from waitlist_signups");
  const empty = await add(pg, 'herb_activity', 5);
  assertEquals(await start(pg, empty), 'held');
  await pg.close();
});

t('at send time: a herb opt-out is skipped, a Friday opt-out still gets the herb email, the founder stays', async () => {
  const pg = await fresh();
  await pg.exec(`insert into waitlist_signups (email, first_name, entry_funnel) values
    ('a@family.org', 'A', 'herb_activity'), ('b@family.org', 'B', 'herb_activity'), ('c@family.org', 'C', 'herb_activity')`);
  const id = await add(pg, 'herb_activity', 4);
  await start(pg, id);
  await pg.exec("insert into email_list_unsubscribes (email, list) values ('a@family.org', 'herb_activity'), ('b@family.org', 'homeschool'), ('founder@family.org', 'herb_activity')");
  const people = (await claim(pg, id)).map((p) => p.email);
  // The founder's own copy does not depend on her opt-out rows in production (the audience adds her back); here the
  // stand-in audience does the same.
  assertEquals(people, ['b@family.org', 'c@family.org', FOUNDER]);
  assertEquals((await one(pg, "select status from list_send_recipients where email = 'a@family.org'")).status, 'skipped');
  await pg.close();
});

t('at send time a Friday email still asks about the Friday list, never the herb list', async () => {
  const pg = await fresh();
  await pg.exec("insert into friday_people values ('a@family.org', 'A'), ('b@family.org', 'B')");
  const id = await add(pg, 'everyone', 2);
  await start(pg, id);
  await pg.exec("insert into email_list_unsubscribes (email, list) values ('a@family.org', 'herb_activity'), ('b@family.org', 'homeschool')");
  assertEquals((await claim(pg, id)).map((p) => p.email), ['a@family.org']);
  await pg.close();
});

t('only the service role can run the replaced functions', async () => {
  const pg = await fresh();
  const rows = (await pg.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon,
      has_function_privilege('authenticated', p.oid, 'execute') as authed, has_function_privilege('service_role', p.oid, 'execute') as service
    from pg_proc p where p.proname in ('list_send_audience', 'list_send_start', 'list_send_claim') order by 1`)).rows as Array<{ proname: string; anon: boolean; authed: boolean; service: boolean }>;
  assertEquals(rows.length, 3);
  for (const r of rows) assert(!r.anon && !r.authed && r.service, JSON.stringify(r));
  await pg.close();
});
