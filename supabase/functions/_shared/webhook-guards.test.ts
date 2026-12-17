// deno test supabase/functions/_shared/webhook-guards.test.ts
//
// The 2026-11-06 checkout audit: an order email that failed and was never re-sent is
// detected, so the webhook can ask Stripe to redeliver the event.

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { starterEarnsCredit, unsentOrderEmails } from './webhook-guards.ts';

const row = (template_key: string, status: string, channel = 'email', triggered_by_status = 'ready_to_fulfill') =>
  ({ channel, template_key, triggered_by_status, status });

Deno.test('a sent confirmation leaves nothing to retry', () => {
  assertEquals(unsentOrderEmails([row('order_confirmation', 'sent')]), []);
});

Deno.test('a failed confirmation with no later send is reported', () => {
  assertEquals(unsentOrderEmails([row('order_confirmation', 'failed')]), ['order_confirmation']);
});

Deno.test('a failure followed by a successful re-send is not reported', () => {
  assertEquals(unsentOrderEmails([row('order_confirmation', 'failed'), row('order_confirmation', 'sent')]), []);
});

Deno.test('repeated failures report the template once', () => {
  assertEquals(
    unsentOrderEmails([row('order_confirmation', 'failed'), row('order_confirmation', 'failed')]),
    ['order_confirmation'],
  );
});

Deno.test('a failed SMS never holds the webhook', () => {
  assertEquals(unsentOrderEmails([row('order_confirmation', 'sent'), row('order_confirmation_sms', 'failed', 'sms')]), []);
});

Deno.test('a send for a different status does not cover a failure', () => {
  assertEquals(
    unsentOrderEmails([row('order_confirmation', 'failed'), row('order_confirmation', 'sent', 'email', 'paid')]),
    ['order_confirmation'],
  );
});

Deno.test('no rows at all is nothing to retry', () => {
  assertEquals(unsentOrderEmails([]), []);
});

// (2026-11-17, Lane 2 area 1 A8) Meta hears only about real paid sales.
import { isMetaReportablePurchase } from "./webhook-guards.ts"

Deno.test("Meta purchase: a paid session with money in it is reported", () => {
  if (!isMetaReportablePurchase({ payment_status: "paid", amount_total: 2900 })) throw new Error("paid $29 should report")
})

Deno.test("Meta purchase: unpaid, free, missing or unknown sessions are not reported", () => {
  for (const s of [
    { payment_status: "unpaid", amount_total: 2900 },
    { payment_status: "no_payment_required", amount_total: 0 },
    { payment_status: "paid", amount_total: 0 },
    { payment_status: "paid", amount_total: null },
    { payment_status: null, amount_total: 2900 },
    {},
  ]) {
    if (isMetaReportablePurchase(s)) throw new Error(`should not report ${JSON.stringify(s)}`)
  }
})

// 2026-12-14: a Starter that cost the family nothing earns no $39 credit (Camila: gifted Starters earn none).
Deno.test('a $0 Starter (100%-off code) earns no credit; a paid one does; a missing amount still does', () => {
  assertEquals(starterEarnsCredit({ amount_total: 0 }), false);
  assertEquals(starterEarnsCredit({ amount_total: 3900 }), true);
  assertEquals(starterEarnsCredit({ amount_total: 3510 }), true, '10% off is still a paid Starter');
  assertEquals(starterEarnsCredit({ amount_total: 100 }), true, 'a $1 test code still pays');
  assertEquals(starterEarnsCredit({ amount_total: null }), true);
  assertEquals(starterEarnsCredit({}), true);
});

Deno.test('stripe-webhook asks starterEarnsCredit before it mints a Starter credit', async () => {
  const src = (await Deno.readTextFile(new URL('../stripe-webhook/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  const fn = src.slice(src.indexOf('async function handleStarterUnitPurchase('));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  const guard = body.indexOf('if (!starterEarnsCredit(session))');
  const mint = body.indexOf('issueStarterCreditForBand(');
  if (guard < 0 || mint < 0 || guard > mint) throw new Error('the $0 guard must come before the credit is minted');
});
