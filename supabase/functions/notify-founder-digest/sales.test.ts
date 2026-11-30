// deno test --no-lock -A supabase/functions/notify-founder-digest/sales.test.ts
//
// The digest's Sales section: bands, add-ons, Starter sources, the yesterday vs
// 7-day split, and the internal / E2E exclusions. No network.

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  isInternalEmail,
  salesHtml,
  salesTextLines,
  salesTotal,
  tallySales,
  type SalesOrderRow,
} from './sales.ts';

const WIN = {
  dayStart: '2026-09-23T00:00:00-06:00',
  dayEnd: '2026-09-24T00:00:00-06:00',
  weekStart: '2026-09-17T00:00:00-06:00',
};
const YESTERDAY = '2026-09-23T15:00:00+00:00';
const EARLIER = '2026-09-19T15:00:00+00:00';

function order(p: Partial<SalesOrderRow> & { skus?: [string, number][] }): SalesOrderRow {
  return {
    // A real-looking address: @example.com is a test fixture domain, internal since fix 5b.
    customer_email: p.customer_email ?? 'mom@gmail.com',
    lookup_key: p.lookup_key ?? (p.skus?.[0]?.[0] ?? null),
    quantity: p.quantity ?? null,
    created_at: p.created_at ?? YESTERDAY,
    e2e: p.e2e ?? null,
    is_internal: p.is_internal,
    order_items: p.order_items ?? (p.skus ?? []).map(([sku, quantity]) => ({ quantity, products: { sku } })),
  };
}

Deno.test('printed sets count by band and extra notebooks count as add-ons', () => {
  const s = tallySales([
    order({ skus: [['sprouts_print_set', 1], ['sprouts_nb_print', 2]] }),
    order({ skus: [['seedlings_print_set', 1], ['seedlings_nb_print', 1]] }),
    order({ skus: [['seedlings_nb_print', 1]] }),
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.setsSprouts, 1);
  assertEquals(s.yesterday.setsSeedlings, 1);
  assertEquals(s.yesterday.nbSprouts, 2);
  assertEquals(s.yesterday.nbSeedlings, 2);
});

Deno.test('Starter Units come from orders.lookup_key plus ESA deliveries, by band', () => {
  const s = tallySales(
    [
      order({ lookup_key: 'sprouts_starter_unit', order_items: [] }),
      order({ lookup_key: 'seedlings_starter_unit', order_items: [], created_at: EARLIER }),
    ],
    [
      { email: 'esa@gmail.com', band: 'seedlings', created_at: YESTERDAY },
      { email: 'esa2@gmail.com', band: null, created_at: EARLIER },
    ],
    { yesterday: 1, week: 3 },
    WIN,
  );
  assertEquals(s.yesterday.starterSprouts, 1);
  assertEquals(s.yesterday.starterSeedlings, 1);
  assertEquals(s.week.starterSprouts, 2);
  assertEquals(s.week.starterSeedlings, 2);
  assertEquals(s.yesterday.esaPaid, 1);
  assertEquals(s.week.esaPaid, 3);
});

Deno.test('yesterday is inside the week; rows outside the week are ignored', () => {
  const s = tallySales([
    order({ skus: [['sprouts_print_set', 1]], created_at: YESTERDAY }),
    order({ skus: [['sprouts_print_set', 1]], created_at: EARLIER }),
    order({ skus: [['sprouts_print_set', 1]], created_at: '2026-09-16T12:00:00+00:00' }),
    order({ skus: [['sprouts_print_set', 1]], created_at: '2026-09-24T07:00:00+00:00' }),
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.setsSprouts, 1);
  assertEquals(s.week.setsSprouts, 2);
});

Deno.test('internal buyers, E2E purchases and other products are excluded', () => {
  const s = tallySales([
    order({ skus: [['sprouts_print_set', 1]], customer_email: 'hello@edeninstitute.health' }),
    order({ skus: [['sprouts_print_set', 1]], customer_email: 'Hello+e2e7@EdenInstitute.health' }),
    order({ skus: [['sprouts_print_set', 1]], e2e: 'true' }),
    order({ skus: [['sprouts_kit', 1]] }),
    order({ lookup_key: 'deep_dive_guide', order_items: [] }),
  ], [{ email: 'grammarswag@gmail.com', band: 'sprouts', created_at: YESTERDAY }], { yesterday: 0, week: 0 }, WIN, new Set(['grammarswag@gmail.com']));
  assertEquals(salesTotal(s.yesterday), 0);
  assertEquals(salesTotal(s.week), 0);
  assert(isInternalEmail(' hello@edeninstitute.health '));
  // Fix 5b (2026-11-30): one person rule with public.is_internal_person.
  assert(isInternalEmail('anyone@edeninstitute.health'));
  assert(isInternalEmail('buyer@example.com'));
  assert(!isInternalEmail('parent@gmail.com'));
  assert(isInternalEmail(' CoOliveira@Hotmail.com ', new Set(['cooliveira@hotmail.com'])));
  assert(!isInternalEmail('grammarswag@gmail.com'), 'listed addresses come only from internal_testers');
});

Deno.test('fix 5b: an order flagged is_internal is excluded even from a customer-looking address', () => {
  const s = tallySales([
    order({ skus: [['seedlings_print_set', 1]], customer_email: 'parent@gmail.com', is_internal: true }),
    order({ skus: [['seedlings_print_set', 1]], customer_email: 'parent2@gmail.com', is_internal: false }),
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.setsSeedlings, 1);
});

Deno.test('an order whose line items are missing still counts once by lookup_key', () => {
  const s = tallySales([order({ lookup_key: 'seedlings_print_set', order_items: [] })], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.setsSeedlings, 1);
});

Deno.test('text and HTML render every row, with no kit, preorder or founding wording', () => {
  const s = tallySales([order({ skus: [['sprouts_print_set', 1], ['sprouts_nb_print', 1]] })], [], { yesterday: 0, week: 1 }, WIN);
  const text = salesTextLines(s).join('\n');
  assert(text.startsWith('Sales (yesterday / last 7 days):'));
  assert(text.includes('1 / 1\tPrinted set, Sprouts'));
  assert(text.includes('1 / 1\tExtra notebook add-on, Sprouts'));
  assert(text.includes('0 / 1\tESA invoices paid'));
  const html = salesHtml(s);
  assert(html.includes('>Sales</p>') && html.includes('Last 7 days') && html.includes('Starter Unit, Seedlings'));
  for (const out of [text, html]) {
    assert(!/kit|preorder|founding|—/i.test(out), out);
  }
});

Deno.test('a failed read is shown, not hidden', () => {
  assert(salesTextLines(null).join('\n').includes('could not be read'));
  assert(salesHtml(null).includes('could not be read'));
});

// ── Online Year (2026-11-30, punch #483) ──
function oy(band: 'sprouts' | 'seedlings', lic: [string, string, string][], p: Partial<SalesOrderRow> = {}): SalesOrderRow {
  return {
    ...order({ lookup_key: `online_year_${band}`, order_items: [], ...p }),
    online_year_licenses: lic.map(([kind, b, status]) => ({ kind, band: b, status })),
  };
}

Deno.test('Online Year counts each child: first child and sibling, by band', () => {
  const s = tallySales([
    oy('sprouts', [['first_child', 'sprouts', 'active'], ['sibling', 'sprouts', 'active'], ['sibling', 'sprouts', 'active']]),
    oy('seedlings', [['first_child', 'seedlings', 'active']], { created_at: EARLIER }),
    oy('seedlings', [['sibling', 'seedlings', 'active']]), // a sibling added later: its own order
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.oyFirstSprouts, 1);
  assertEquals(s.yesterday.oySiblingSprouts, 2);
  assertEquals(s.yesterday.oyFirstSeedlings, 0);
  assertEquals(s.yesterday.oySiblingSeedlings, 1);
  assertEquals(s.week.oyFirstSeedlings, 1);
  assertEquals(s.week.oySiblingSeedlings, 1);
  assertEquals(salesTotal(s.yesterday), 4);
  assertEquals(salesTotal(s.week), 5);
});

Deno.test('Online Year: a closed (refunded / disputed) license is not counted; a paid order with no license yet still counts once', () => {
  const s = tallySales([
    oy('sprouts', [['first_child', 'sprouts', 'closed'], ['sibling', 'sprouts', 'closed']]),
    oy('seedlings', []),
    order({ lookup_key: 'online_year_sprouts', order_items: [] }), // embed absent
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(s.yesterday.oyFirstSprouts, 1);
  assertEquals(s.yesterday.oySiblingSprouts, 0);
  assertEquals(s.yesterday.oyFirstSeedlings, 1);
  assertEquals(salesTotal(s.yesterday), 2);
});

Deno.test('Online Year: internal buyers and E2E test orders are excluded (the 11/25 test orders and ET-1065)', () => {
  const s = tallySales([
    oy('sprouts', [['first_child', 'sprouts', 'active']], { customer_email: 'hello@edeninstitute.health' }),
    oy('sprouts', [['first_child', 'sprouts', 'active']], { e2e: 'true' }),
  ], [], { yesterday: 0, week: 0 }, WIN);
  assertEquals(salesTotal(s.week), 0);
});

Deno.test('Online Year rows render in text and HTML', () => {
  const s = tallySales([oy('sprouts', [['first_child', 'sprouts', 'active'], ['sibling', 'sprouts', 'active']])], [], { yesterday: 0, week: 0 }, WIN);
  const text = salesTextLines(s).join('\n');
  assert(text.includes('1 / 1\tOnline Year, Sprouts, first child'));
  assert(text.includes('1 / 1\tOnline Year, Sprouts, sibling'));
  assert(text.includes('0 / 0\tOnline Year, Seedlings, first child'));
  assert(text.includes('0 / 0\tOnline Year, Seedlings, sibling'));
  const html = salesHtml(s);
  assert(html.includes('Online Year, Seedlings, sibling'));
  assert(!/—/.test(text + html));
});
