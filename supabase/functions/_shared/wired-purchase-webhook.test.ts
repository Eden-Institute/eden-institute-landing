// The paid Wired path in stripe-webhook (punch 19cabe10, 2026-12-15): one purchase, delivered twice, unlocks once
// and emails once; the E2E twin's alerts say TEST. The database is a fake that applies the same uniqueness rules as
// wired_grant_purchase (migration 20261121145819) and orders (UNIQUE stripe_checkout_session_id); wired-pdf is
// modelled by its contract: it claims QUEUED jobs only, emails each once and marks it sent.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handleWiredPurchase, type WiredPurchaseSession, WIRED_PURCHASE_ALERT_SUBJECT } from './wired-purchase-webhook.ts';

const FAM = 'fam-1';
const K1 = 'kid-1';
const K2 = 'kid-2';
const RANK: Record<string, number> = { free: 1, blueprint: 2, family_map: 3 };

interface World {
  orders: { id: string; session: string; lookup_key: string }[];
  pending: { id: string; family_id: string; product: string; child_ids: string[]; quiz_year: number; paid_order_id: string | null }[];
  children: { id: string; family_id: string; removed_at: string | null; unlocked_via: string | null }[];
  buyers: { id: string; order_id: string; product: string; email: string }[];
  unlocks: { order_id: string; child_id: string; product: string }[];
  jobs: { id: string; order_id: string; kind: string; child_id: string | null; status: 'queued' | 'sent'; email: string }[];
  emails: { to: string; job: string }[];
  alerts: { subject: string; text: string }[];
  kicks: number;
}

function world(product: string, childIds: string[]): World {
  return {
    orders: [],
    pending: [{ id: 'pend-1', family_id: FAM, product, child_ids: childIds, quiz_year: 2026, paid_order_id: null }],
    children: [
      { id: K1, family_id: FAM, removed_at: null, unlocked_via: 'free' },
      { id: K2, family_id: FAM, removed_at: null, unlocked_via: null },
    ],
    buyers: [], unlocks: [], jobs: [], emails: [], alerts: [], kicks: 0,
  };
}

/** wired_grant_purchase, rule for rule (ON CONFLICT DO NOTHING / NOT EXISTS), against the fake world. */
function grant(w: World, a: Record<string, unknown>) {
  const pend = w.pending.find((p) => p.id === a.p_pending_id);
  if (!pend) return { status: 'no_pending' };
  const orderId = String(a.p_order_id);
  if (pend.paid_order_id && pend.paid_order_id !== orderId) return { status: 'pending_used_by_other_order' };
  let buyer = w.buyers.find((b) => b.order_id === orderId && b.product === pend.product);
  if (!buyer) { buyer = { id: `buyer-${w.buyers.length + 1}`, order_id: orderId, product: pend.product, email: String(a.p_email).toLowerCase().trim() }; w.buyers.push(buyer); }
  const covered = w.children.filter((c) => c.family_id === pend.family_id && !c.removed_at && pend.child_ids.includes(c.id)).map((c) => c.id);
  let added = 0;
  for (const cid of covered) {
    if (!w.unlocks.some((u) => u.order_id === orderId && u.child_id === cid)) { w.unlocks.push({ order_id: orderId, child_id: cid, product: String(a.p_unlock_as) }); added++; }
  }
  for (const c of w.children) if (covered.includes(c.id) && (RANK[c.unlocked_via ?? ''] ?? 0) < RANK[String(a.p_unlock_as)]) c.unlocked_via = String(a.p_unlock_as);
  let jobs = 0;
  const addJob = (kind: string, child: string | null) => {
    if (w.jobs.some((j) => j.order_id === orderId && j.kind === kind && j.child_id === child)) return;
    w.jobs.push({ id: `job-${w.jobs.length + 1}`, order_id: orderId, kind, child_id: child, status: 'queued', email: buyer!.email });
    jobs++;
  };
  if (a.p_unlock_as === 'blueprint') covered.forEach((c) => addJob('blueprint', c));
  else if (covered.length) addJob('family_map', null);
  pend.paid_order_id = orderId;
  return { status: 'ok', covered, missing_children: pend.child_ids.length - covered.length, unlock_rows_added: added, pdf_jobs_added: jobs, upgrade_verified: null };
}

function deps(w: World, session: WiredPurchaseSession, test: boolean) {
  // deno-lint-ignore no-explicit-any
  const db: any = {
    from: (table: string) => {
      if (table !== 'orders') throw new Error(`unexpected table ${table}`);
      let id: string | null = null;
      const q = {
        select: () => q,
        eq: (_c: string, v: string) => { id = w.orders.find((o) => o.session === v)?.id ?? null; return q; },
        maybeSingle: () => Promise.resolve({ data: id ? { id } : null, error: null }),
      };
      return q;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name !== 'wired_grant_purchase') throw new Error(`unexpected rpc ${name}`);
      return Promise.resolve({ data: grant(w, args), error: null });
    },
  };
  return {
    db,
    // recordDigitalOrder: upsert ... onConflict stripe_checkout_session_id, ignoreDuplicates.
    recordOrder: (lookupKey: string) => {
      if (!w.orders.some((o) => o.session === session.id)) w.orders.push({ id: `order-${w.orders.length + 1}`, session: session.id, lookup_key: lookupKey });
      return Promise.resolve();
    },
    // wired-pdf: claim each QUEUED job (compare-and-set), email it, mark it sent.
    kickPdf: () => {
      w.kicks++;
      for (const j of w.jobs) if (j.status === 'queued') { j.status = 'sent'; w.emails.push({ to: j.email, job: j.id }); }
    },
    notifyFounder: (subject: string, text: string) => { w.alerts.push({ subject, text }); return Promise.resolve(); },
    test,
    log: () => {}, warn: () => {}, error: () => {},
  };
}

const e2eSession = (product: string, extra: Partial<WiredPurchaseSession> = {}): WiredPurchaseSession => ({
  id: 'cs_test_wired_1',
  payment_status: 'paid',
  amount_total: product === 'blueprint' ? 1900 : 4700,
  customer: 'cus_test_1',
  customer_details: { name: 'E2E Tester' },
  metadata: { lookup_key: 'wired_cart', wired_pending_id: 'pend-1', wired_product: product, wired_extra_children: '0', e2e_test: 'true', email: 'hello@edeninstitute.health' },
  ...extra,
});

Deno.test('E2E Blueprint, delivered twice: one order, one buyer, one unlock, one PDF job, ONE email', async () => {
  const w = world('blueprint', [K2]);
  const s = e2eSession('blueprint');
  const first = await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, true));
  const again = await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, true));
  assertEquals([first.status, again.status], ['granted', 'granted']);
  assertEquals(w.orders.map((o) => o.lookup_key), ['wired_blueprint']);
  assertEquals(w.buyers.map((b) => [b.product, b.email]), [['blueprint', 'hello@edeninstitute.health']]);
  assertEquals(w.unlocks, [{ order_id: 'order-1', child_id: K2, product: 'blueprint' }]);
  assertEquals(w.children.find((c) => c.id === K2)!.unlocked_via, 'blueprint');
  assertEquals(w.jobs.map((j) => [j.kind, j.child_id, j.status]), [['blueprint', K2, 'sent']]);
  assertEquals(w.emails, [{ to: 'hello@edeninstitute.health', job: 'job-1' }]);
  assertEquals(w.alerts, []);
  // The second delivery added nothing.
  assertEquals(again.status === 'granted' ? [again.grant.unlock_rows_added, again.grant.pdf_jobs_added] : null, [0, 0]);
});

Deno.test('E2E Family Map, delivered three times: both children unlocked once, one Family Map email', async () => {
  const w = world('family_map', [K1, K2]);
  const s = e2eSession('family_map');
  for (let i = 0; i < 3; i++) await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, true));
  assertEquals(w.orders.length, 1);
  assertEquals(w.buyers.length, 1);
  assertEquals(w.unlocks.map((u) => [u.child_id, u.product]), [[K1, 'family_map'], [K2, 'family_map']]);
  assertEquals(w.children.map((c) => c.unlocked_via), ['family_map', 'family_map']);
  assertEquals(w.jobs.map((j) => [j.kind, j.child_id]), [['family_map', null]]);
  assertEquals(w.emails.length, 1);
});

Deno.test('the RPC is called with the Stripe buyer (hello@ for E2E), the order and the unlock level', async () => {
  const w = world('blueprint_upgrade', [K1]);
  const s = e2eSession('blueprint_upgrade', { amount_total: 4700 });
  let args: Record<string, unknown> = {};
  const d = deps(w, s, true);
  const rpc = d.db.rpc;
  d.db.rpc = (n: string, a: Record<string, unknown>) => { args = a; return rpc(n, a); };
  await handleWiredPurchase(s, 'hello@edeninstitute.health', d);
  assertEquals(args, {
    p_pending_id: 'pend-1', p_order_id: 'order-1', p_email: 'hello@edeninstitute.health', p_name: 'E2E Tester',
    p_amount_cents: 4700, p_customer: 'cus_test_1', p_unlock_as: 'family_map',
  });
  assertEquals(w.orders[0].lookup_key, 'wired_blueprint_upgrade');
});

Deno.test('E2E alerts say TEST; live alerts are worded exactly as before', async () => {
  for (const test of [true, false]) {
    const w = world('blueprint', [K2]);
    const s = e2eSession('blueprint', { metadata: { lookup_key: 'wired_cart', wired_product: 'blueprint' } });
    const out = await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, test));
    assertEquals(out, { status: 'cannot_grant', reason: 'no wired_pending_id in the session metadata' });
    assertEquals(w.alerts.map((a) => a.subject), [test ? `TEST (E2E): ${WIRED_PURCHASE_ALERT_SUBJECT}` : 'Wired quiz purchase needs a look']);
    assertEquals(w.alerts[0].text.split('\n')[0], 'A Fearfully & Wonderfully Wired purchase went through, but the unlock step reported a problem.');
    assertEquals([w.unlocks.length, w.emails.length], [0, 0]);
  }
});

Deno.test('an unpaid session records nothing and grants nothing', async () => {
  const w = world('blueprint', [K2]);
  const s = e2eSession('blueprint', { payment_status: 'unpaid' });
  assertEquals(await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, true)), { status: 'unpaid' });
  assertEquals([w.orders.length, w.buyers.length, w.unlocks.length, w.kicks], [0, 0, 0, 0]);
});

Deno.test('a removed child is not unlocked, and the founder hears about it once per delivery', async () => {
  const w = world('family_map', [K1, K2]);
  w.children[1].removed_at = '2026-12-01T00:00:00Z';
  const s = e2eSession('family_map');
  await handleWiredPurchase(s, 'hello@edeninstitute.health', deps(w, s, false));
  assertEquals(w.unlocks.map((u) => u.child_id), [K1]);
  assertEquals(w.alerts.map((a) => a.text.includes('1 child(ren) on the order were removed')), [true]);
  assertEquals(w.emails.length, 1);
});

Deno.test('a failed grant throws, so Stripe redelivers', async () => {
  const w = world('blueprint', [K2]);
  const s = e2eSession('blueprint');
  const d = deps(w, s, true);
  d.db.rpc = () => Promise.resolve({ data: null, error: { message: 'boom' } });
  let msg = '';
  try { await handleWiredPurchase(s, 'hello@edeninstitute.health', d); } catch (e) { msg = (e as Error).message; }
  assertEquals(msg, 'wired_grant_purchase failed for session cs_test_wired_1: boom');
  assertEquals(w.kicks, 0);
});
