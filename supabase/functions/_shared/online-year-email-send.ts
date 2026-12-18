// supabase/functions/_shared/online-year-email-send.ts
//
// I/O for the Online Year family emails (OY8, punch #472): reads licenses and parents with the service-role
// client, plans with online-year-emails.ts (pure, tested), sends through Resend with a per-email
// Idempotency-Key, and marks the cron emails sent. Used by stripe-webhook (order emails, right after a grant)
// and online-year-cron (renew + ended, daily).
//
// NEVER THROWS. In the webhook the sale and licenses are already recorded; an email problem is logged and
// reported in the return value, never allowed to fail or retry the webhook.

import { SELLER_ADDRESS, SELLER_LEGAL_NAME } from './receipt.ts';
import { alertCopyMissed, copyEmailFor, sendWithCopy } from './order-copy.ts';
import { ONLINE_YEAR_BAND_LABEL, ONLINE_YEAR_PRICE_CENTS, readOnlineYearMetadata } from './online-year-checkout.ts';
import { type Receipt, paidWithFromRaw, receiptBalances, renderReceiptHtml, renderReceiptText } from './receipt.ts';
import { OY_EMAIL_FROM, OY_EMAIL_REPLY_TO, planCronEmails, planOrderEmails, ENDED_GRACE_DAYS, RENEW_DAYS, type OyEmail, type OyLicense, type OyParent } from './online-year-emails.ts';

export const OY_EMAIL_ADDRESS = `${SELLER_LEGAL_NAME} · ${SELLER_ADDRESS}`;
const LIC_COLS = 'id, parent_id, band, child_name, kind, starts_at, ends_at, status, order_id, renews_license_id, renew_notice_sent_at, ended_notice_sent_at';

// deno-lint-ignore no-explicit-any
type Db = any;

export async function sendOyEmail(e: OyEmail, resendKey: string, category: string, fetchImpl: typeof fetch = fetch, copy: string | null = null): Promise<boolean> {
  if (!resendKey) {
    console.error('online-year email: RESEND_API_KEY missing; not sent');
    return false;
  }
  const res = await sendWithCopy(copy, (cc) => fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    // One key, one body: the family-only resend after a refused copy needs its own key.
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': copy && !cc ? `${e.idempotencyKey}-family` : e.idempotencyKey },
    body: JSON.stringify({
      from: OY_EMAIL_FROM,
      reply_to: OY_EMAIL_REPLY_TO,
      to: [e.to],
      ...(cc ? { cc: [cc] } : {}),
      subject: e.subject,
      html: e.html,
      text: e.text,
      tags: [{ name: 'category', value: category }, { name: 'campaign', value: 'online_year' }],
    }),
  }), `online-year email ${e.idempotencyKey}`);
  if (!res.ok) console.error(`online-year email: Resend ${res.status} for ${e.idempotencyKey}`, (await res.text().catch(() => '')).slice(0, 300));
  return res.ok;
}

const asParent = (r: { id: unknown; email: unknown; first_name: unknown }): OyParent => ({ id: String(r.id), email: String(r.email), first_name: (r.first_name as string | null) ?? null });

/**
 * The itemized receipt for an Online Year order (2026-12-14). Only program-cart orders get it: the
 * approved "ready" email carries no price, and a scholarship program needs one that says who it was for.
 * One line per child. If the lines ever disagree with what Stripe charged, the subtotal Stripe charged is
 * shown as one line instead, so the receipt always adds up.
 */
// deno-lint-ignore no-explicit-any
export function onlineYearReceipt(order: any): Receipt | null {
  const raw = order?.raw ?? {};
  const cart = readOnlineYearMetadata(raw.metadata);
  if (!cart) return null;
  const totals = raw.total_details ?? {};
  const tax = Number(order.tax_cents ?? totals.amount_tax ?? 0);
  const discount = Number(totals.amount_discount ?? 0);
  const total = Number(order.amount_total_cents ?? 0);
  const name = `Eden's Table Online Year, ${ONLINE_YEAR_BAND_LABEL[cart.band]}: 36-week homeschool science curriculum, read online for 12 months`;
  const r: Receipt = {
    orderNumber: order.order_number ?? null,
    purchasedAt: order.created_at ?? null,
    billTo: raw.customer_details?.name ?? null,
    lines: cart.children.map((c) => ({ name: `${name}. Student: ${c.name}`, quantity: 1, unitCents: ONLINE_YEAR_PRICE_CENTS[c.kind] })),
    discountCents: discount,
    shippingCents: 0,
    taxCents: tax,
    totalCents: total,
    gradeLevel: cart.band === 'sprouts' ? 'K-2' : '3-5',
    paidWith: paidWithFromRaw(raw),
  };
  if (receiptBalances(r)) return r;
  const names = cart.children.map((c) => c.name).join(', ');
  return { ...r, lines: [{ name: `${name}. ${cart.children.length > 1 ? 'Students' : 'Student'}: ${names}`, quantity: 1, unitCents: total - tax + discount }] };
}

/** The "ready" email with the receipt above its footer line. */
export function withReceipt(e: OyEmail, r: Receipt): OyEmail {
  const footerAt = e.html.indexOf('<div style="border-top:1px solid #eeeeee');
  const textAt = e.text.lastIndexOf('--\n');
  if (footerAt < 0 || textAt < 0) throw new Error('the Online Year email has no footer to place the receipt above');
  return {
    ...e,
    html: e.html.slice(0, footerAt) + renderReceiptHtml(r) + e.html.slice(footerAt),
    text: `${e.text.slice(0, textAt)}${renderReceiptText(r)}\n\n${e.text.slice(textAt)}`,
  };
}

/**
 * The program-cart half of this order: who to copy and the receipt, or nulls for every ordinary order. A
 * failed read costs the program its copy, never the family their email: it is logged, Camila is told, and
 * the family's email goes out alone.
 */
async function programSide(db: Db, orderId: string): Promise<{ copy: string | null; receipt: Receipt | null }> {
  try {
    const { data: o, error } = await db.from('orders')
      .select('id, order_number, created_at, customer_email, amount_total_cents, tax_cents, raw').eq('id', orderId).maybeSingle();
    if (error) throw new Error(error.message);
    const copy = copyEmailFor(o);
    if (!copy) return { copy: null, receipt: null };
    const receipt = onlineYearReceipt(o);
    if (!receipt) console.error(`online-year email: NO itemized receipt for program order ${orderId}`);
    return { copy, receipt };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    console.error('online-year email: could not read who to copy; sending to the family only', why);
    await alertCopyMissed(`Online Year order ${orderId}, if it came from a program cart`, `the order could not be read (${why})`);
    return { copy: null, receipt: null };
  }
}

/** Email 1 or 2 for a just-granted order. Returns how many went out; never throws. */
export async function sendOnlineYearOrderEmails(db: Db, orderId: string, resendKey: string): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  try {
    const { data: orderLics, error } = await db.from('online_year_licenses').select(LIC_COLS).eq('order_id', orderId);
    if (error) throw new Error(error.message);
    if (!orderLics?.length) return { sent, failed };
    const parentId = String(orderLics[0].parent_id);
    const { data: p, error: pe } = await db.from('online_year_parents').select('id, email, first_name').eq('id', parentId).single();
    if (pe || !p) throw new Error(pe?.message ?? 'no parent');
    const { data: fam, error: fe } = await db.from('online_year_licenses').select(LIC_COLS).eq('parent_id', parentId);
    if (fe) throw new Error(fe.message);
    const { copy, receipt } = await programSide(db, orderId);
    let receiptDue = receipt;
    for (const planned of planOrderEmails(asParent(p), orderId, orderLics as OyLicense[], (fam ?? []) as OyLicense[], OY_EMAIL_ADDRESS)) {
      // One receipt per order, on its first email.
      const e = receiptDue ? withReceipt(planned, receiptDue) : planned;
      receiptDue = null;
      (await sendOyEmail(e, resendKey, e.idempotencyKey.startsWith('oy-ready') ? 'online_year_ready' : 'online_year_sibling', fetch, copy)) ? sent++ : failed++;
    }
  } catch (err) {
    console.error('online-year order emails failed', err instanceof Error ? err.message : String(err));
    failed++;
  }
  return { sent, failed };
}

/** The daily job (online-year-cron). Returns what it did; never throws. */
export async function runOnlineYearCron(db: Db, resendKey: string, now: Date = new Date()): Promise<{ due: number; sent: number; failed: number }> {
  let sent = 0, failed = 0, due = 0;
  try {
    const from = new Date(now.getTime() - ENDED_GRACE_DAYS * 86_400_000).toISOString();
    const to = new Date(now.getTime() + RENEW_DAYS * 86_400_000).toISOString();
    const { data: ending, error } = await db.from('online_year_licenses').select(LIC_COLS).eq('status', 'active').gte('ends_at', from).lte('ends_at', to);
    if (error) throw new Error(error.message);
    if (!ending?.length) return { due, sent, failed };
    const parentIds = [...new Set((ending as OyLicense[]).map((l) => l.parent_id))];
    // Everything those families hold: renewals (renews_license_id) and running siblings both live there.
    const { data: fam, error: fe } = await db.from('online_year_licenses').select(LIC_COLS).in('parent_id', parentIds);
    if (fe) throw new Error(fe.message);
    const { data: ps, error: pe } = await db.from('online_year_parents').select('id, email, first_name').in('id', parentIds);
    if (pe) throw new Error(pe.message);
    const parents = new Map<string, OyParent>((ps ?? []).map((r: { id: unknown; email: unknown; first_name: unknown }) => [String(r.id), asParent(r)]));
    const emails = planCronEmails(now, (fam ?? []) as OyLicense[], parents, OY_EMAIL_ADDRESS);
    due = emails.length;
    // Renewal notices carry a price and a Renew button, so they go to the family only (order-copy.ts).
    for (const e of emails) {
      const ok = await sendOyEmail(e, resendKey, e.mark?.column === 'renew_notice_sent_at' ? 'online_year_renew_14' : 'online_year_ended');
      if (ok && e.mark) {
        const { error: me } = await db.from('online_year_licenses').update({ [e.mark.column]: now.toISOString() }).eq('id', e.mark.licenseId).is(e.mark.column, null);
        if (me) console.error(`online-year cron: sent but not marked ${e.idempotencyKey}: ${me.message}`);
      }
      ok ? sent++ : failed++;
    }
  } catch (err) {
    console.error('online-year cron failed', err instanceof Error ? err.message : String(err));
    failed++;
  }
  return { due, sent, failed };
}
