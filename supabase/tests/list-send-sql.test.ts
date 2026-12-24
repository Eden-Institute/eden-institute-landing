// deno test --no-lock --node-modules-dir=none --allow-env --allow-net --allow-read supabase/tests/
//
// Runs the real list_send migration in an in-memory Postgres (PGlite). broadcast_audience and
// email_send_blocked are stand-ins: they live in production and are tested by use there.

import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PGlite } from 'npm:@electric-sql/pglite@0.3.14';

const MIGRATION = new URL('../migrations/20261223175054_list_send.sql', import.meta.url);
// 2026-12-23: the herb activity migration replaces three of these functions, so every test below runs against the
// functions as production has them now (its own tests: list-send-herb-sql.test.ts).
const HERB_MIGRATION = new URL('../migrations/20261224062100_list_send_herb_activity.sql', import.meta.url);
const FOUNDER = 'founder@family.org';
const TOPIC = 'topic-1';

async function fresh(people: number) {
  const pg = new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create table app_settings (founder_email text);
    insert into app_settings values ('${FOUNDER}');
    create table email_topic_preferences (email text, topic_id text, subscription text);
    create table list_people (email text, first_name text);
    create table left_list (email text);
    create function broadcast_audience(p_audience text, p_as_of timestamptz) returns table(email text, first_name text, band text)
      language sql stable as $$ select email, first_name, null::text from list_people $$;
    create function email_send_blocked(p_email text, p_list text, p_at timestamptz) returns boolean
      language sql stable as $$ select exists (select 1 from left_list l where l.email = p_email) and p_list = 'homeschool' $$;
    insert into list_people select 'p' || lpad(g::text, 4, '0') || '@family.org', 'N' || g from generate_series(1, ${people}) g;
  `);
  await pg.exec(await Deno.readTextFile(MIGRATION));
  await pg.exec(await Deno.readTextFile(HERB_MIGRATION));
  return pg;
}
// deno-lint-ignore no-explicit-any
type Pg = any;
const one = async (pg: Pg, sql: string, args: unknown[] = []) => (await pg.query(sql, args)).rows[0];
async function add(pg: Pg, expected: number, due = "now() - interval '1 minute'", audience = 'everyone') {
  const r = await one(pg, `insert into list_sends (name, subject, html, html_sha256, campaign, content, audience, topic, topic_id, status, scheduled_at, expected_count)
    values (gen_random_uuid()::text, 's', 'h', 'x', 'c', 'c', $1, 'fridays', '${TOPIC}', 'scheduled', ${due}, $2) returning id`, [audience, expected]);
  return r.id as string;
}
const start = async (pg: Pg, id: string) => (await one(pg, 'select list_send_start($1) v', [id])).v;
const claim = async (pg: Pg, id: string) => (await pg.query('select * from list_send_claim($1)', [id])).rows as Array<{ batch_no: number; refusals: number; email: string; first_name: string }>;
const settle = (pg: Pg, id: string, b: number, result: string, ids: string[] = []) =>
  pg.query('select list_send_settle($1, $2, $3, $4, $5)', [id, b, result, ids, result === 'sent' ? null : 'why']);
const finish = async (pg: Pg, id: string) => (await one(pg, 'select list_send_finish($1) v', [id])).v;
const count = async (pg: Pg, id: string, status: string) =>
  Number((await one(pg, 'select count(*) n from list_send_recipients where send_id = $1 and status = $2', [id, status])).n);

const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

t('everyone gets exactly one, in batches of 100, with the right Resend id', async () => {
  const pg = await fresh(250);
  const id = await add(pg, 250);
  assertEquals(await start(pg, id), 'sending');
  assertEquals(await start(pg, id), null); // a second run cannot take the list again
  const seen: string[] = [];
  const sizes: number[] = [];
  for (let people = await claim(pg, id); people.length; people = await claim(pg, id)) {
    sizes.push(people.length);
    assertEquals(await finish(pg, id), false);
    seen.push(...people.map((p) => p.email));
    await settle(pg, id, people[0].batch_no, 'sent', people.map((p) => `id-${p.email}`));
  }
  assertEquals(sizes, [100, 100, 50]);
  assertEquals(new Set(seen).size, 250);
  assertEquals(seen.length, 250);
  assertEquals(Number((await one(pg, "select count(*) n from list_send_recipients where resend_email_id <> 'id-' || email or resend_email_id is null")).n), 0);
  assertEquals(await finish(pg, id), true);
  assertEquals(await finish(pg, id), false);
  await pg.close();
});

t('a topic opt-out, a bad address and a duplicate are left out; the founder stays', async () => {
  const pg = await fresh(30);
  await pg.exec(`
    insert into list_people values ('${FOUNDER}', 'C'), ('bad address@family.org', 'x'), ('a@b.com,c@d.com', 'x'), ('a@b..com', 'x'), ('.a@b.com', 'x'), ('a@-b.com', 'x'), ('a@b', 'x'), ('qa@example.com', 'x'), ('qa@mail.test', 'x'), ('o''neil+eden@sub.my-co.org', 'ok'), ('p0001@family.org', 'again');
    insert into email_topic_preferences values ('P0002@family.org ', '${TOPIC}', 'opt_out'), ('p0003@family.org', 'another', 'opt_out'),
      ('p0004@family.org', '${TOPIC}', 'opt_in'), ('${FOUNDER}', '${TOPIC}', 'opt_out');
  `);
  const emails = (await pg.query<{ email: string }>("select email from list_send_audience('everyone', $1) order by email", [TOPIC])).rows.map((r) => r.email);
  assertEquals(emails.length, 31); // 30 people - 1 opt-out + the founder + the odd but real address
  assert(emails.includes(FOUNDER) && !emails.includes('p0002@family.org') && emails.includes('p0003@family.org'));
  await pg.close();
});

t('someone who unsubscribes after the list is taken is skipped; the founder is not', async () => {
  const pg = await fresh(120);
  await pg.exec(`insert into list_people values ('${FOUNDER}', 'C')`);
  const id = await add(pg, 121);
  await start(pg, id);
  await pg.exec(`insert into left_list values ('p0050@family.org'), ('${FOUNDER}')`);
  const seen: string[] = [];
  for (let people = await claim(pg, id); people.length; people = await claim(pg, id)) {
    seen.push(...people.map((p) => p.email));
    await settle(pg, id, people[0].batch_no, 'sent', people.map(() => 'x'));
  }
  assertEquals(seen.length, 120);
  assert(seen.includes(FOUNDER) && !seen.includes('p0050@family.org'));
  assertEquals(await count(pg, id, 'skipped'), 1);
  await pg.close();
});

t('a batch where everyone left is closed without stopping the rest', async () => {
  const pg = await fresh(150);
  const id = await add(pg, 150);
  await start(pg, id);
  await pg.exec("insert into left_list select email from list_send_recipients where batch_no = 0");
  const people = await claim(pg, id);
  assertEquals([people.length, people[0].batch_no], [50, 1]);
  await settle(pg, id, 1, 'sent', people.map(() => 'x'));
  assertEquals(await claim(pg, id), []);
  assertEquals(await finish(pg, id), true);
  await pg.close();
});

t('two runs never hold the same batch; a dead run is picked up after 10 minutes with the same people', async () => {
  const pg = await fresh(150);
  const id = await add(pg, 150);
  await start(pg, id);
  const a = await claim(pg, id);
  const b = await claim(pg, id);
  assert(a[0].batch_no !== b[0].batch_no);
  assertEquals(await claim(pg, id), []);
  await pg.exec("update list_send_batches set claimed_at = now() - interval '11 minutes' where batch_no = 0");
  // An opt-out in between must not change a batch Resend may already have: same key, same people.
  await pg.exec("insert into left_list values ('p0001@family.org')");
  assertEquals(await claim(pg, id), a);
  await pg.close();
});

t('an unclear answer retries at once, keeps its first clock, and stops for good after 23 hours', async () => {
  const pg = await fresh(10);
  const id = await add(pg, 10);
  await start(pg, id);
  const a = await claim(pg, id);
  await pg.exec("update list_send_batches set first_claimed_at = now() - interval '22 hours'");
  await settle(pg, id, 0, 'retry');
  assertEquals(await claim(pg, id), a);
  // A 429 on a later try must not reset the clock: the first try may have gone out.
  await settle(pg, id, 0, 'refused');
  assertEquals((await one(pg, "select status, first_claimed_at < now() - interval '21 hours' as kept from list_send_batches")), { status: 'sending', kept: true });
  await pg.exec("update list_send_batches set first_claimed_at = now() - interval '24 hours'");
  assertEquals(await claim(pg, id), []);
  assertEquals(await count(pg, id, 'unknown'), 10);
  assertEquals(await finish(pg, id), true);
  await pg.close();
});

t('a refused first try starts over cleanly', async () => {
  const pg = await fresh(10);
  const id = await add(pg, 10);
  await start(pg, id);
  await claim(pg, id);
  await settle(pg, id, 0, 'refused');
  assertEquals(await one(pg, 'select status, attempts, refusals, first_claimed_at from list_send_batches'), { status: 'pending', attempts: 0, refusals: 1, first_claimed_at: null });
  const again = await claim(pg, id);
  assertEquals([again.length, again[0].refusals], [10, 1]);
  await pg.close();
});

t('one bad address can be taken out of a held email, and only then', async () => {
  const pg = await fresh(3);
  const id = await add(pg, 3);
  const skip = async (email: string) => (await one(pg, 'select list_send_skip($1, $2) v', [id, email])).v;
  await start(pg, id);
  assertEquals(await skip('p0002@family.org'), false); // still sending
  await claim(pg, id);
  await settle(pg, id, 0, 'refused');
  await pg.query("update list_sends set status = 'held' where id = $1", [id]);
  assertEquals(await skip('nobody@family.org'), false);
  assertEquals(await skip(' P0002@family.org '), true);
  await pg.query("update list_sends set status = 'sending' where id = $1", [id]);
  assertEquals((await claim(pg, id)).map((p) => p.email), ['p0001@family.org', 'p0003@family.org']);
  // Now it may have gone out, so its people can no longer change.
  await settle(pg, id, 0, 'retry');
  await pg.query("update list_sends set status = 'held' where id = $1", [id]);
  assertEquals(await skip('p0001@family.org'), false);
  await pg.close();
});

t('an email resumed later drops anyone who has left its audience since', async () => {
  const pg = await fresh(5);
  const id = await add(pg, 5);
  await start(pg, id);
  await pg.exec(`delete from list_people where email = 'p0001@family.org';
    insert into email_topic_preferences values ('p0002@family.org', '${TOPIC}', 'opt_out');
    update list_sends set started_at = now() - interval '2 days'`);
  assertEquals((await claim(pg, id)).map((p) => p.email), ['p0003@family.org', 'p0004@family.org', 'p0005@family.org']);
  await pg.close();
});

t('a late answer cannot reopen or rewrite a batch that is already sent', async () => {
  const pg = await fresh(3);
  const id = await add(pg, 3);
  await start(pg, id);
  await claim(pg, id);
  await settle(pg, id, 0, 'sent', ['1', '2', '3']);
  await settle(pg, id, 0, 'retry');
  await settle(pg, id, 0, 'refused');
  await settle(pg, id, 0, 'sent', ['9', '9', '9']);
  assertEquals(await claim(pg, id), []);
  assertEquals((await pg.query<{ v: string }>('select resend_email_id v from list_send_recipients order by email')).rows.map((r) => r.v), ['1', '2', '3']);
  await assertRejects(() => settle(pg, id, 0, 'nonsense'));
  await pg.close();
});

t('held, with nobody mailed: over 6 hours late, an empty list, or a list that halved or doubled', async () => {
  const pg = await fresh(100);
  const cases: Array<[string, string | null]> = [
    [await add(pg, 100, "now() - interval '7 hours'"), 'held'],
    [await add(pg, 201), 'held'],
    [await add(pg, 49), 'held'],
    [await add(pg, 200), 'sending'],
    [await add(pg, 50), 'sending'],
    [await add(pg, 100, "now() + interval '1 hour'"), null],
  ];
  for (const [id, want] of cases) {
    assertEquals(await start(pg, id), want);
    if (want !== 'sending') assertEquals(await claim(pg, id), []);
    if (want === 'held') assert((await one(pg, 'select held_reason r from list_sends where id = $1', [id])).r);
  }
  await pg.exec('delete from list_people');
  assertEquals(await start(pg, await add(pg, 100)), 'held');
  await pg.close();
});

t('a canceled or held email hands out no more batches', async () => {
  const pg = await fresh(300);
  const id = await add(pg, 300);
  await start(pg, id);
  await claim(pg, id);
  for (const status of ['held', 'canceled']) {
    await pg.query('update list_sends set status = $2 where id = $1', [id, status]);
    assertEquals(await claim(pg, id), []);
  }
  await pg.close();
});

t('only the service role can read or run any of it', async () => {
  const pg = await fresh(1);
  for (const role of ['anon', 'authenticated']) {
    await pg.exec(`set role ${role}`);
    for (const q of ['select * from list_sends', 'select * from list_send_recipients', "select list_send_count('everyone', 'x')", 'select * from list_send_totals()']) {
      await assertRejects(() => pg.query(q), Error, 'permission denied');
    }
    await pg.exec('reset role');
  }
  await pg.exec('set role service_role');
  assertEquals((await one(pg, "select list_send_count('everyone', 'x') n")).n, 1);
  await pg.close();
});
