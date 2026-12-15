// deno test --no-lock --allow-env --allow-net --allow-read supabase/functions/_shared/wired-pilot-cover.test.ts
//
// A tester's 3rd child (ticket 1.4f, APPROVED by Camila 2026-12-14: "Yes, let the free Family Map cover up to 5").
//   - The cover is SQL (public.wired_pilot_cover_child, called inside wired_submit under the family lock). There is no
//     database in these tests, so the SQL is checked as TEXT: wired_submit is the live 20261210020000 body plus ONE
//     marked block; every guard (selected tester, has the free Family Map, not yet covered, fewer than 5 covered)
//     returns before any write; a covered child re-arms her one pilot Family Map job with a new delivery round.
//   - wired-pdf (the runner, wired-pilot-cover-runner.test.ts) sends a re-armed round under a fresh Idempotency-Key.
//   - The save path (processSubmission) is checked with a fake PostgREST: when wired_submit reports the child unlocked,
//     Email 1 is queued and the TypeScript writes no job and calls no grant (the re-arm is inside wired_submit's own
//     transaction); a non-tester's locked 3rd child stays locked.
//   - pilotLock: which tester words a still-locked child gets on the results page.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PILOT_MAP_CHILDREN, pdfDeliveryKey, pilotLock, pilotLocks } from './wired-pilot-cover.ts';
import { processSubmission } from './wired-submit-flow.ts';
import { parseSubmission } from './wired-submit-core.ts';
import { submitSurvey } from './wired-pilot.ts';

// Line endings vary with the checkout (core.autocrlf), so compare as LF.
const mig = (name: string) => Deno.readTextFileSync(new URL(`../../migrations/${name}`, import.meta.url)).replace(/\r\n/g, "\n");
const NEW_MIG = '20261214180000_wired_pilot_map_covers_later_children.sql';
const OLD_SUBMIT = '20261210020000_wired_v2_child_turn.sql';
function body(sql: string, fn: string): string {
  const i = sql.indexOf(`function public.${fn}(`);
  assert(i >= 0, `${fn} not found`);
  const a = sql.indexOf('$$', i) + 2;
  return sql.slice(a, sql.indexOf('$$', a));
}

// ── the SQL, as text ──
Deno.test('wired_submit: the 20261210020000 body exactly, plus ONE marked block before the final unlocked read', () => {
  const oldB = body(mig(OLD_SUBMIT), 'wired_submit');
  const newB = body(mig(NEW_MIG), 'wired_submit');
  const block = [
    "  -- NEW (2026-12-14, ticket 1.4f): a selected tester's free Family Map covers this child too, up to 5 children, and",
    '  -- her Family Map is sent again with it (wired_pilot_cover_child returns false, writing nothing, for anyone else).',
    "  -- Mom's own quiz only, never a retake.",
    "  if not v_pilot and coalesce(p->>'rater_role', 'mom') = 'mom' then",
    '    perform public.wired_pilot_cover_child(v_family, v_child, v_year);',
    '  end if;',
    '',
    '',
  ].join('\n');
  const anchor = '  select unlocked_via into v_unlocked from public.wired_children where id = v_child;';
  assertEquals(oldB.split(anchor).length, 2);
  assertEquals(newB, oldB.replace(anchor, block + anchor), 'nothing else in wired_submit may change');
  // The cover runs after the session insert (an already_completed repeat returns before it) and after the family lock,
  // in the same transaction as the save: no second call that could fail on its own.
  assert(newB.indexOf('for update') < newB.indexOf('wired_pilot_cover_child'));
  assert(newB.indexOf("'already_completed', 'family_id', v_family, 'child_id'") < newB.indexOf('wired_pilot_cover_child'));
});

/** The cover function, whitespace-collapsed, split at its first write: every `return false` must sit before it. */
function cover() {
  const f = body(mig(NEW_MIG), 'wired_pilot_cover_child').replace(/\s+/g, ' ');
  const firstWrite = f.indexOf('insert into public.wired_unlocks');
  assert(firstWrite > 0);
  return { f, guards: f.slice(0, firstWrite), writes: f.slice(firstWrite) };
}

Deno.test('cover: a NON-tester gets neither an unlock row nor a Family Map job (the tester check returns before any write)', () => {
  const { guards, writes } = cover();
  assert(guards.includes("where f.id = p_family and a.status = 'selected') then return false"));
  assert(!/insert|update/.test(guards.replace(/for update/g, '')), 'no write before the guards are all passed');
  assert(!/return false/.test(writes), 'once writing starts it finishes: unlock row and job together');
  assert(writes.includes('wired_pdf_jobs'), 'the job write is after every guard');
});

Deno.test('cover: the 6th child gets neither (5 covered live children returns before any write)', () => {
  const { guards } = cover();
  assert(guards.includes('select count(distinct u.child_id) into v_covered from public.wired_unlocks u join public.wired_children c on c.id = u.child_id'));
  assert(guards.includes("u.product = 'pilot_family_map' and c.removed_at is null"), 'covered = live children only');
  assert(guards.includes('if v_covered >= 5 then return false'));
  assertEquals(PILOT_MAP_CHILDREN, 5);
  // only before Survey 2 is nothing covered here (Survey 2's own grant does it)
  assert(guards.includes("where family_id = p_family and product = 'pilot_family_map') then return false"));
});

Deno.test('cover: a covered 3rd child is unlocked as pilot and re-arms her Family Map job with a NEW delivery round', () => {
  const { guards, writes } = cover();
  assert(guards.includes("(unlocked_via is null or unlocked_via = 'free')"));
  assert(writes.includes("insert into public.wired_unlocks (family_id, child_id, product) values (p_family, p_child, 'pilot_family_map')"));
  assert(writes.includes("update public.wired_children set unlocked_via = 'pilot', unlocked_at = coalesce(unlocked_at, now()) where id = p_child and family_id = p_family and unlocked_via is null"));
  // the family's one pilot Family Map job (order_id null, child_id null: the unique index's row)
  assert(writes.includes("from public.wired_pdf_jobs where family_id = p_family and kind = 'family_map' and order_id is null and child_id is null for update"));
  assert(writes.includes("elsif v_status <> 'queued' then update public.wired_pdf_jobs set status = 'queued', attempts = 0, last_error = null, claimed_at = null, delivery_round = delivery_round + 1 where id = v_job"),
    "re-armed with a new round (a job still 'queued' is not built yet, so it already includes the child)");
  // none at all (should not happen: Survey 2's grant writes one): add one, the unique index's way
  assert(writes.includes("if v_job is null then insert into public.wired_pdf_jobs (family_id, child_id, kind, quiz_year, status) values (p_family, null, 'family_map', p_quiz_year, 'queued') on conflict (family_id, kind, child_id) where order_id is null do nothing"));
  assert(/alter table public\.wired_pdf_jobs add column if not exists delivery_round integer not null default 0;/.test(mig(NEW_MIG)));
});

Deno.test('cover: a FREE 2nd child after Survey 2 gets the pilot_family_map row and the job, and stays free', () => {
  const { guards, writes } = cover();
  assert(guards.includes("(unlocked_via is null or unlocked_via = 'free')"), 'a free child passes the first guard');
  assert(guards.includes("if exists (select 1 from public.wired_unlocks where family_id = p_family and child_id = p_child and product = 'pilot_family_map') then return false"),
    'a child already in her Family Map (a repeat quiz) changes nothing and sends nothing');
  // the only unlocked_via write is for a locked child: a free child keeps 'free'
  assertEquals(writes.match(/update public\.wired_children/g)?.length, 1);
  assert(writes.includes('and unlocked_via is null;'));
  assert(writes.indexOf('wired_pdf_jobs') > writes.indexOf('update public.wired_children'), 'the job write is not inside the locked-only branch');
  assert(!/if v_\w+ is null then insert into public\.wired_unlocks/.test(writes));
});

Deno.test('cover: service role only, and safe to run twice', () => {
  const sql = mig(NEW_MIG);
  assert(/revoke all on function public\.wired_pilot_cover_child\(uuid, uuid, integer\) from public, anon, authenticated;/.test(sql));
  assert(/grant execute on function public\.wired_pilot_cover_child\(uuid, uuid, integer\) to service_role;/.test(sql));
  assert(/drop function if exists public\.wired_pilot_cover_child\(uuid, uuid\);/.test(sql));
  assert(!/\bcreate function\b/i.test(sql) && !/\bcreate table\b/i.test(sql), 'create or replace only');
  assert(!/next rebuild/i.test(sql), 'the false "next rebuild picks the child up" claim is gone');
});

Deno.test('pdfDeliveryKey: round 0 is the old key exactly; a re-armed round gets a fresh one; a retry keeps its round', () => {
  assertEquals(pdfDeliveryKey('j1', 0), 'wired-pdf-j1');
  assertEquals(pdfDeliveryKey('j1', null), 'wired-pdf-j1', 'a row read before the column existed');
  assertEquals(pdfDeliveryKey('j1', undefined), 'wired-pdf-j1');
  assertEquals(pdfDeliveryKey('j1', 0, true), 'wired-pdf-test-j1');
  assertEquals(pdfDeliveryKey('j1', 1), 'wired-pdf-j1-r1');
  assertEquals(pdfDeliveryKey('j1', 2, true), 'wired-pdf-test-j1-r2');
  assert(pdfDeliveryKey('j1', 1) !== pdfDeliveryKey('j1', 2));
});

Deno.test('wired_pilot_grant (Survey 2) is unchanged: it covers the first 5 children on file, so a 3rd child added before Survey 2 opens then', () => {
  const g = body(mig('20261120221915_wired_w12_pilot.sql'), 'wired_pilot_grant').replace(/\s+/g, ' ');
  assert(g.includes('where c.family_id = p_family and c.removed_at is null order by c.created_at limit 5'));
  assert(!mig(NEW_MIG).includes('function public.wired_pilot_grant('), 'not redefined here');
});

// ── the results page words for a still-locked child ──
const kids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `k${i + 1}` }));
Deno.test('pilotLock: before Survey 2 the first 5 get the surveys line, a 6th the "all 5 are in" line', () => {
  assertEquals(pilotLock('k3', kids(3), []), 'surveys');
  assertEquals(pilotLock('k5', kids(5), []), 'surveys');
  assertEquals(pilotLock('k6', kids(6), []), 'full');
  assertEquals(pilotLock('gone', kids(3), []), null);
});
Deno.test('pilotLock: after Survey 2 a locked child reads "all 5 are in" only when 5 live children are covered', () => {
  assertEquals(pilotLock('k6', kids(6), ['k1', 'k2', 'k3', 'k4', 'k5']), 'full');
  // a covered child who was removed does not count
  assertEquals(pilotLock('k6', kids(6).filter((k) => k.id !== 'k2'), ['k1', 'k2', 'k3', 'k4', 'k5']), null);
  assertEquals(pilotLock('k3', kids(3), ['k1', 'k2']), null, 'room left: never a wrong line');
});
Deno.test('pilotLocks: reads only this family, and nothing when no child is locked', async () => {
  const seen: string[] = [];
  globalThis.fetch = ((input: string | URL) => {
    const p = decodeURIComponent(String(input).split('/rest/v1/')[1] ?? '');
    seen.push(p);
    const v = p.startsWith('wired_children?') ? kids(6) : p.startsWith('wired_unlocks?') ? ['k1', 'k2', 'k3', 'k4', 'k5'].map((child_id) => ({ child_id })) : [];
    return Promise.resolve(new Response(JSON.stringify(v), { status: 200 }));
  }) as typeof fetch;
  assertEquals((await pilotLocks({ url: 'https://db', key: 'k' }, FAM, [])).size, 0);
  assertEquals(seen, []);
  const m = await pilotLocks({ url: 'https://db', key: 'k' }, FAM, ['k6']);
  assertEquals(m.get('k6'), 'full');
  assert(seen.every((p) => p.includes(`family_id=eq.${FAM}`)));
  assert(seen.some((p) => p.includes('product=eq.pilot_family_map')));
});

// ── the save path ──
const DB = { url: 'https://db', key: 'k' };
const FAM = '11111111-1111-4111-8111-111111111111';
const KID = '33333333-3333-4333-8333-333333333333';
type Seen = { path: string; method: string; body?: unknown };
function route(handler: (path: string, method: string, body: unknown) => unknown): Seen[] {
  const seen: Seen[] = [];
  globalThis.fetch = ((input: string | URL, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const b = init.body ? JSON.parse(String(init.body)) : undefined;
    const path = decodeURIComponent(String(input).split('/rest/v1/')[1] ?? '');
    seen.push({ path, method, body: b });
    const v = handler(path, method, b);
    return Promise.resolve(new Response(v === undefined || v === null ? null : JSON.stringify(v), { status: v === undefined || v === null ? 201 : 200 }));
  }) as typeof fetch;
  return seen;
}
const G35 = JSON.parse(Deno.readTextFileSync(new URL('./wired-banks/g35-v1.json', import.meta.url)));
const FA = { kids: '3', prep: 'light', frustration: 'time', approach: 'charlotte_mason', budget: '100_300', esa: 'no' };
function sub(email: string) {
  const parsed = parseSubmission({
    email, child: { nickname: 'Ana', grade: 4 }, bank_version: 'g35-v1', family_answers: FA,
    answers: {
      scenarios: Object.fromEntries(G35.scenarios.map((s: { id: string; options: { id: string }[] }) => [s.id, s.options[0].id])),
      frequency: Object.fromEntries(G35.frequency.map((f: { id: string }) => [f.id, 4])),
    },
  });
  assert(parsed.ok);
  return parsed.ok ? parsed.value : (null as never);
}
/** wired_submit's answer stands in for the database: `unlocked` is what the SQL above decides. */
function saveWith(unlocked: boolean) {
  return route((p, m) => {
    if (p.startsWith('wired_question_banks?')) return [{ bank: G35 }];
    if (p.startsWith('wired_families?')) return [{ id: FAM }];
    if (p.startsWith('wired_children?')) return [{ id: 'k1', nickname: 'Lily' }, { id: 'k2', nickname: 'Ben' }];
    if (p.startsWith('wired_curricula?')) return [];
    if (p === 'rpc/wired_submit') return { status: 'ok', family_id: FAM, child_id: KID, unlocked, new_child: true };
    if (m === 'GET') return [];
    return null;
  });
}
const emailOne = (seen: Seen[]) => seen.filter((s) => s.method === 'POST' && s.path === 'wired_email_queue' && (s.body as { position?: number })?.position === 1);
const familyMapJobs = (seen: Seen[]) => seen.filter((s) => s.method !== 'GET' && (s.path.startsWith('wired_pdf_jobs') || s.path.startsWith('rpc/wired_pilot_grant')));

Deno.test("tester's 3rd child after Survey 2: open at once, Email 1 queued, no extra job or grant from the TypeScript", async () => {
  const seen = saveWith(true);
  const out = await processSubmission(DB, sub('tester@example.com'), { pepper: 'p'.repeat(40) });
  assertEquals([out.status, (out as { unlocked?: boolean }).unlocked], ['ok', true]);
  const res = (out as { results?: { unlocked?: boolean; scores?: unknown } }).results!;
  assert(res.unlocked && res.scores, 'her full results, like any unlocked child');
  assertEquals(emailOne(seen).length, 1);
  assertEquals((emailOne(seen)[0].body as { child_id: string }).child_id, KID);
  assertEquals(familyMapJobs(seen), [], 'her Family Map is re-armed inside wired_submit (SQL above), never by a second call');
  // one write to the database for the unlock itself: wired_submit
  assertEquals(seen.filter((s) => s.path.startsWith('rpc/')).map((s) => s.path), ['rpc/wired_submit']);
});

Deno.test("a NON-tester's 3rd child (and a tester's 6th, or one before Survey 2) stays locked: top wiring only, no Email 1", async () => {
  const seen = saveWith(false);
  const out = await processSubmission(DB, sub('mom@example.com'), { pepper: 'p'.repeat(40) });
  assertEquals([out.status, (out as { unlocked?: boolean }).unlocked], ['ok', false]);
  const res = (out as { results?: Record<string, unknown> }).results!;
  assertEquals(res.unlocked, false);
  assert(res.preview && !res.scores && !res.matches, 'a locked child gets only the top wiring');
  assertEquals(res.offers, { blueprint: true, family_map: true }, 'both offers stay for a paying family');
  assertEquals(emailOne(seen).length, 0);
  assertEquals(familyMapJobs(seen), []);
});

Deno.test("tester's 3rd child before Survey 2: Survey 2 then gives the Family Map grant (it covers the first 5 on file)", async () => {
  const NOW = new Date('2026-12-20T15:00:00Z');
  const seen = route((p, m) => {
    if (p.startsWith('wired_pilot_progress')) return [{ family_id: FAM, child_id: 'k1', step1_at: '2026-12-10T00:00:00Z', step2_at: null, step3_at: null, step4_at: null }];
    if (p.startsWith('wired_sessions')) return [{ id: 's1', completed_at: '2026-12-01T00:00:00Z' }];
    if (p.startsWith('rpc/')) return { status: 'granted' };
    if (m === 'GET') return [];
    return null;
  });
  const out = await submitSurvey(DB, FAM, 'k1', 'accuracy', { overall: 'Very' }, () => undefined, NOW);
  assertEquals(out, { status: 'ok', step: 2, unlocked: 'family_map' });
  const grant = seen.find((s) => s.path === 'rpc/wired_pilot_grant')!.body as Record<string, unknown>;
  assertEquals([grant.p_family, grant.p_product], [FAM, 'pilot_family_map']);
});
