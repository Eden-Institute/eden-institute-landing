// deno test --no-lock --allow-env --allow-net --allow-read supabase/functions/_shared/wired-pilot-cover.test.ts
//
// A tester's 3rd child (ticket 1.4f, APPROVED by Camila 2026-12-14: "Yes, let the free Family Map cover up to 5").
//   - The unlock is SQL (public.wired_pilot_cover_child, called inside wired_submit under the family lock). There is no
//     database in these tests, so the SQL is checked as text: wired_submit is the live 20261210020000 body plus ONE
//     marked block; the rule's guards (selected tester, has the free Family Map, fewer than 5 covered) are all there;
//     and it never queues a PDF job.
//   - The save path (processSubmission) is checked with a fake PostgREST: when wired_submit reports the child unlocked,
//     Email 1 is queued and NO Family Map job or second grant is written; a non-tester's locked 3rd child stays locked.
//   - pilotLock: which tester words a still-locked child gets on the results page.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PILOT_MAP_CHILDREN, pilotLock, pilotLocks } from './wired-pilot-cover.ts';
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
    "  -- NEW (2026-12-14, ticket 1.4f): a selected tester's free Family Map covers this child too, up to 5 children",
    '  -- (wired_pilot_cover_child returns false, writing nothing, for anyone else). Mom\'s own quiz only, never a retake.',
    "  if not v_pilot and coalesce(p->>'rater_role', 'mom') = 'mom' then",
    '    perform public.wired_pilot_cover_child(v_family, v_child);',
    '  end if;',
    '',
    '',
  ].join('\n');
  const anchor = '  select unlocked_via into v_unlocked from public.wired_children where id = v_child;';
  assertEquals(oldB.split(anchor).length, 2);
  assertEquals(newB, oldB.replace(anchor, block + anchor), 'nothing else in wired_submit may change');
  // The cover runs after the session insert (an already_completed repeat returns before it) and after the family lock.
  assert(newB.indexOf('for update') < newB.indexOf('wired_pilot_cover_child'));
  assert(newB.indexOf("'already_completed', 'family_id', v_family, 'child_id'") < newB.indexOf('wired_pilot_cover_child'));
});

Deno.test('wired_pilot_cover_child: selected tester + free Family Map + fewer than 5 covered, pilot unlock, no PDF job', () => {
  const sql = mig(NEW_MIG);
  const f = body(sql, 'wired_pilot_cover_child').replace(/\s+/g, ' ');
  // every guard, in order, each returning before any write
  const guards = [
    'removed_at is null and unlocked_via is null',
    "a.status = 'selected'",
    "product = 'pilot_family_map') then return false",
    'if v_covered >= 5 then return false',
  ].map((g) => f.indexOf(g));
  assert(guards.every((g) => g >= 0), `guards: ${guards}`);
  assertEquals([...guards].sort((a, b) => a - b), guards);
  assert(guards[3] < f.indexOf('insert into public.wired_unlocks'));
  assert(f.includes("count(distinct u.child_id)") && f.includes('c.removed_at is null'), 'covered = live children only');
  assert(f.includes("'pilot_family_map'") && f.includes("unlocked_via = 'pilot'"), 'the same unlock as wired_pilot_grant');
  assert(!/wired_pdf_jobs/.test(f), 'no Family Map PDF job: the next rebuild reads every pilot_family_map unlock');
  assertEquals(PILOT_MAP_CHILDREN, 5);
  // service role only, and safe to run twice
  assert(/revoke all on function public\.wired_pilot_cover_child\(uuid, uuid\) from public, anon, authenticated;/.test(sql));
  assert(/grant execute on function public\.wired_pilot_cover_child\(uuid, uuid\) to service_role;/.test(sql));
  assert(!/\bcreate function\b/i.test(sql) && !/\bcreate table\b/i.test(sql), 'create or replace only');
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

Deno.test("tester's 3rd child after Survey 2: open at once, Email 1 queued, no second Family Map job", async () => {
  const seen = saveWith(true);
  const out = await processSubmission(DB, sub('tester@example.com'), { pepper: 'p'.repeat(40) });
  assertEquals([out.status, (out as { unlocked?: boolean }).unlocked], ['ok', true]);
  const res = (out as { results?: { unlocked?: boolean; scores?: unknown } }).results!;
  assert(res.unlocked && res.scores, 'her full results, like any unlocked child');
  assertEquals(emailOne(seen).length, 1);
  assertEquals((emailOne(seen)[0].body as { child_id: string }).child_id, KID);
  assertEquals(familyMapJobs(seen), [], 'the next Family Map rebuild picks the child up');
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
