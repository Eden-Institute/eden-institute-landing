// supabase/functions/_shared/wired-purchase-webhook.ts
//
// Fearfully & Wonderfully Wired (W6, 2026-11-19): what stripe-webhook does with a paid wired_cart session.
// Moved out of stripe-webhook/index.ts on 2026-12-15 (punch 19cabe10) with the I/O injected, so the paid path
// and its redelivery behaviour are unit tested in CI (wired-purchase-webhook.test.ts), and so the
// stripe-webhook-e2e twin runs the very same code for a test-card purchase. Only stripe-webhook imports it.
//
// 1. Record the sale (orders, idempotent on the session; lookup_key wired_<product>).
// 2. wired_grant_purchase: wired_buyers row, wired_unlocks + unlocked_via for every covered child, and the
//    durable PDF job(s), in ONE transaction, idempotent on the order (wired_buyers UNIQUE (order_id, product),
//    an unlock is added only when none exists for (order, child), wired_pdf_jobs UNIQUE (order_id, kind,
//    child_id)). A failure THROWS so Stripe redelivers (step 1 is a no-op the second time).
// 3. Kick wired-pdf, which builds and emails the PDF. It claims a QUEUED job by compare-and-set and marks it
//    sent, with a Resend Idempotency-Key per job, so a second kick (a redelivered event) emails nothing.
// No Resend contact is created for a wired buyer (answer 7), so this path deliberately skips the contact sync.
//
// E2E (deps.test, the stripe-webhook-e2e twin): identical, except every founder alert says TEST. The orders row
// is filed internal by the orders_set_internal trigger (a cs_test_ session, metadata e2e_test, and the forced
// hello@ buyer), and wired_buyers.email is that same hello@ address.

import { WIRED_CART_KEY } from './wired-checkout.ts';

// deno-lint-ignore no-explicit-any
type Db = any;

/** The fields of a Stripe Checkout Session this path reads. */
export interface WiredPurchaseSession {
  id: string;
  payment_status?: string | null;
  metadata?: Record<string, string> | null;
  amount_total?: number | null;
  customer?: string | { id: string } | null;
  customer_details?: { name?: string | null } | null;
}

export interface WiredPurchaseDeps {
  db: Db;
  /** Record the sale in orders under this lookup_key (idempotent on the session id). Throws on a real DB error. */
  recordOrder: (lookupKey: string) => Promise<void>;
  /** Fire-and-forget nudge to wired-pdf. Never throws. */
  kickPdf: () => void;
  /** Email the founder. Never throws. */
  notifyFounder: (subject: string, text: string) => Promise<void>;
  /** The stripe-webhook-e2e twin: alerts say TEST. */
  test?: boolean;
  log?: (line: string) => void;
  error?: (line: string) => void;
  warn?: (line: string) => void;
}

export const WIRED_PURCHASE_ALERT_SUBJECT = 'Wired quiz purchase needs a look';

export type WiredPurchaseOutcome =
  | { status: 'unpaid' }
  | { status: 'cannot_grant'; reason: string }
  | { status: 'granted'; grant: Record<string, unknown> }
  | { status: 'grant_problem'; grant: Record<string, unknown> };

export async function handleWiredPurchase(
  session: WiredPurchaseSession,
  email: string | null,
  deps: WiredPurchaseDeps,
): Promise<WiredPurchaseOutcome> {
  const log = deps.log ?? ((l: string) => console.log(l));
  const error = deps.error ?? ((l: string) => console.error(l));
  const warn = deps.warn ?? ((l: string) => console.warn(l));
  const sid = session.id;
  if (session.payment_status === 'unpaid') {
    warn(`[${sid}] wired cart completed with payment_status=unpaid; not granting`);
    return { status: 'unpaid' };
  }
  const product = (session.metadata?.wired_product as string | undefined) ?? '';
  const pendingId = (session.metadata?.wired_pending_id as string | undefined) ?? '';
  const orderKey = product ? `wired_${product}` : WIRED_CART_KEY;
  await deps.recordOrder(orderKey);
  const { data: orderRow } = await deps.db
    .from('orders').select('id').eq('stripe_checkout_session_id', sid).maybeSingle();
  const orderId = orderRow?.id ?? null;

  const alert = (why: string) => deps.notifyFounder(
    `${deps.test ? 'TEST (E2E): ' : ''}${WIRED_PURCHASE_ALERT_SUBJECT}`,
    [
      'A Fearfully & Wonderfully Wired purchase went through, but the unlock step reported a problem.',
      '',
      `Buyer: ${email ?? '(no email)'}`,
      `Stripe session: ${sid}`,
      `What happened: ${why}`,
      '',
      'The payment and order are recorded. Ask Claude (Lane 2) to check this purchase.',
    ].join('\n'),
  );

  if (!orderId || !pendingId || !email) {
    const why = !orderId ? 'no orders row after recording' : !pendingId ? 'no wired_pending_id in the session metadata' : 'no buyer email';
    error(`[${sid}] wired purchase cannot be granted: ${why}`);
    await alert(why);
    return { status: 'cannot_grant', reason: why };
  }
  const unlockAs = product === 'blueprint' ? 'blueprint' : 'family_map';
  const { data, error: rpcErr } = await deps.db.rpc('wired_grant_purchase', {
    p_pending_id: pendingId,
    p_order_id: orderId,
    p_email: email,
    p_name: session.customer_details?.name ?? null,
    p_amount_cents: session.amount_total ?? 0,
    p_customer: typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
    p_unlock_as: unlockAs,
  });
  if (rpcErr) throw new Error(`wired_grant_purchase failed for session ${sid}: ${rpcErr.message}`);
  log(`[${sid}] wired grant: ${JSON.stringify(data)}`);
  const out = (data ?? {}) as Record<string, unknown>;
  // W7: build + email the PDF now (fire-and-forget); the 5-minute cron is the safety net.
  if (out.status === 'ok') deps.kickPdf();
  if (out.status !== 'ok') {
    await alert(`grant status ${String(out.status)}`);
  } else if (out.upgrade_verified === false) {
    await alert('the $28 upgrade was paid but no same-year Blueprint was found; the Family Map was granted anyway');
  } else if (Number(out.missing_children ?? 0) > 0) {
    await alert(`${out.missing_children} child(ren) on the order were removed before payment and were not unlocked`);
  }
  return out.status === 'ok' ? { status: 'granted', grant: out } : { status: 'grant_problem', grant: out };
}
