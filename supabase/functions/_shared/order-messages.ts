// supabase/functions/_shared/order-messages.ts
//
// Transactional order messages, bound to STATE TRANSITIONS (never a global preorder flag),
// plus the guarded dispatcher that records each send to message_log so nothing double-sends.
// Voice rule: no em dashes (feedback_no_em_dashes).

import { emailWrapperTransactional } from './nurture-email-templates.ts';
import { escapeHtml, safeHttpsUrl } from './html-escape.ts';
import { OrderStatus } from './order-state.ts';
import { SHIP_GUARANTEE_TEXT, SHIP_TARGET } from './order-config.ts';
import { LULU_PRODUCTION_DELAY_MINUTES, isBookBand, luluProductBySku, printBandForOrder, printBandNameForOrder } from './lulu-config.ts';
import { Db, OrderRow, hasSentMessage, logMessage } from './order-db.ts';
import { sendSms } from './order-sms.ts';
import { captureException } from './sentry.ts';
import { Receipt, loadOrderReceipt, renderReceiptHtml } from './receipt.ts';
import { tagEmailHtml } from './email-utm.ts';
import { SHIPPED_NOTE, DELIVERED_NOTE, DELIVERED_HERBS_NOTE, DELIVERED_NOTEBOOK_NOTE } from './founding-family-templates.ts';
import { copyEmailFor, sendWithCopy } from './order-copy.ts';
import { giftStarterPhrase, parseGiftBands, printGiftOfferFromMetadata } from './sale-offers.ts';

const FROM = 'Camila at The Eden Institute <hello@edeninstitute.health>';
const REPLY_TO = 'hello@edeninstitute.health';
const BRAND = { forest: '#2C3E2D', text: '#3D3832', gold: '#C5A44E', sage: '#5C7A5C' };

// ── text helpers (match homeschool-followup-templates.ts so chrome is identical) ──
function p(text: string, extra = ''): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:0 0 16px 0;${extra}">${text}</p>`;
}
function heading(text: string): string {
  return `<h2 style="font-family:Georgia,serif;font-size:22px;line-height:1.3;color:${BRAND.forest};margin:0 0 16px 0;font-weight:bold;">${text}</h2>`;
}
function signature(): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:24px 0 4px 0;">Grace and health,</p>` +
    `<p style="font-family:Georgia,serif;font-size:16px;color:${BRAND.text};font-weight:bold;margin:0;">Camila</p>` +
    `<p style="font-family:Georgia,serif;font-size:14px;color:${BRAND.text};margin:4px 0 0 0;">The Eden Institute</p>`;
}
function money(cents: number | null): string {
  return cents == null ? '' : `$${(cents / 100).toFixed(2)}`;
}
function firstName(order: OrderRow): string {
  const n = (order.shipping_name ?? '').trim().split(/\s+/)[0];
  // The payer types this name at Stripe checkout; it goes into email HTML.
  return escapeHtml(n || 'there');
}

export function buildPreorderConfirmationEmail(order: OrderRow): { subject: string; html: string } {
  const item = order.product_label ? order.product_label : 'your order';
  const amount = money(order.amount_total_cents);
  const body =
    p(`Hi ${firstName(order)},`) +
    // Wording is deliberately tier-NEUTRAL. This template has no way to tell a
    // founding buyer from a retail one: OrderRow carries no product_id and no
    // founding flag, and it fires on the paid transition for every order,
    // including those placed after the founding 500 close. It therefore may not
    // assert the founding price OR "founding member" status.
    // It also may not imply Founding Family status, which is a SEPARATE tier
    // (first 50 PAID orders, founder decision 2026-07-25) that this email cannot
    // detect either. See PreorderBuyBox.tsx and launch email 8, which both keep
    // the two claims apart.
    p(`Thank you. Your preorder is confirmed and your kit is reserved in the first print run.`) +
    heading('Your order') +
    // The order number is the handle the customer needs for any later question, and
    // /returns tells them to quote it. Before this it existed nowhere they could see.
    (order.order_number
      ? p(`Order number: <strong>${order.order_number}</strong><br>`
        + `Keep this. Quote it in any email to us about your order.`)
      : '') +
    p(`${item}${amount ? `: ${amount} (charged today)` : ''}`) +
    p(`Your patience helps fund the first print run of this curriculum. The amount above is what you paid today.`) +
    p(`If your order is one of the first fifty, I will write to you separately about Founding Families.`) +
    // Two dates, deliberately. The first is what we are aiming for; the second is the
    // binding commitment the FTC delay-notice clock runs on. Both must be plainly
    // visible: if only the target were prominent, it would become the stated time.
    p(`We are aiming to ship in <strong>${SHIP_TARGET}</strong>.`) +
    p(`Your guaranteed ship date is <strong>on or before ${SHIP_GUARANTEE_TEXT}</strong>. `
      + `If we cannot ship by then, we will write to you before that date, and you may `
      + `cancel for a full refund.`) +
    p(`Your card was charged today. You can also cancel for a full refund at any point `
      + `before your order ships, by replying to this email.`) +
    p(`We are so grateful to have you with us this early.`) +
    signature();
  const html = emailWrapperTransactional(body, 'preorder');
  return { subject: 'Your preorder is confirmed', html };
}

// Returns RAW values (orderSmsText reuses them as plain text); escape at HTML use sites.
function trackingBits(order: OrderRow): { carrier: string; code: string; link: string | null } {
  const carrier = order.shipping_carrier ?? 'the carrier';
  const code = order.tracking_number ?? '';
  // Lulu supplies this URL; only an https link may become an href.
  const link = safeHttpsUrl(order.tracking_url);
  return { carrier, code, link };
}

const PRINT_CANCEL_HOURS = Math.round(LULU_PRODUCTION_DELAY_MINUTES / 60);

/**
 * The band name a print order's messages use: 'Sprouts' or 'Seedlings', from
 * orders.lookup_key (2026-09-23). Every order that is not a Seedlings print
 * order, including all orders placed before bands existed, reads 'Sprouts', so
 * the Sprouts wording is exactly what it always was. An order led by the
 * both-bands bundle (2026-09-26) reads 'Sprouts and Seedlings'.
 */
function printBandName(order: OrderRow): string {
  return printBandNameForOrder(order);
}

/** Camila's book Back to Eden (2026-09-25): its own wording, never curriculum wording. */
function isBookOrder(order: OrderRow): boolean {
  return isBookBand(printBandForOrder(order));
}
/** Which of her books: 'Back to Eden' or, since 2026-12-28, 'Unschooled by Design'. */
function bookTitle(order: OrderRow): string {
  return printBandNameForOrder(order);
}
function isBackToEden(order: OrderRow): boolean {
  return printBandForOrder(order) === 'bte';
}

/**
 * (2026-11-18) A box holding only extra Student Notebooks, with no Teacher's Guide in it. lookup_key is the
 * order's first item, and checkout sorts add-ons last and refuses a notebook without its set, so a Stripe order
 * never leads with one; an ESA family's notebook bought on its own invoice becomes its own order that does.
 */
export function isNotebookOnlyOrder(order: OrderRow): boolean {
  return order.lookup_key ? luluProductBySku(order.lookup_key)?.addOn === true : false;
}

/**
 * (2026-11-18) An ESA order is one box per form submission when it can be (esa-fulfil.ts planEsaPrint). When some
 * of the family's invoices print in a different box (another band, another address, or one paid much later),
 * esa-fulfil records them in raw.esa_ships_separately, and the shipped and delivered emails say so, so a family
 * that sees one box knows the rest is coming.
 */
export function partOfOrderNote(order: OrderRow): string {
  const others = order.raw?.esa_ships_separately;
  if (!Array.isArray(others) || others.length === 0) return '';
  return p(`This box is one part of your order. The rest is coming in its own box, so if only one shows up, the other is on its way.`);
}

// ── Back to Eden printed-book emails (2026-09-25) ──────────────────────────────
// Same facts as the curriculum emails (48-hour pause, tracking on ship, about two
// to three weeks), none of the curriculum words. Founder to review the voice.
function buildBookOrderConfirmationEmail(order: OrderRow, receipt: Receipt | null): { subject: string; html: string } {
  const item = order.product_label ? escapeHtml(order.product_label) : `your copy of ${bookTitle(order)}`;
  const amount = money(order.amount_total_cents);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`Thank you so much!! Your order is in, and your copy of <em>${bookTitle(order)}</em> is about to be printed just for you.`) +
    heading('Your order') +
    (order.order_number
      ? p(`Order number: <strong>${order.order_number}</strong><br>`
        + `Keep this one. It is how I find you fast if you ever need anything.`)
      : '') +
    (receipt ? renderReceiptHtml(receipt) : p(`${item}${amount ? `: ${amount}, charged today` : ''}`)) +
    heading('What happens now') +
    p(`Every copy is printed to order, so there is a <strong>${PRINT_CANCEL_HOURS} hour pause</strong> before printing `
      + `starts. If the address is wrong or you changed your mind, just reply to this email in that window and I will `
      + `fix it or refund you in full. Once printing starts it cannot be changed.`) +
    p(`After that your book prints, gets packed and goes in the mail, and you will get an email from me with tracking `
      + `the day it ships. Plan on about two to three weeks from today to your door.`) +
    p(`${isBackToEden(order) ? 'This book is where everything I teach began. ' : ''}I am so glad it is coming to you.`) +
    signature();
  return { subject: `Your copy of ${bookTitle(order)} is ordered${order.order_number ? ` (${order.order_number})` : ''}`, html: emailWrapperTransactional(body, 'order') };
}

function buildBookShippedEmail(order: OrderRow): { subject: string; html: string } {
  const item = order.product_label ? order.product_label : bookTitle(order);
  const { carrier, code, link } = trackingBits(order);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`It is on the way!! Your <strong>${escapeHtml(item)}</strong> shipped today${carrier !== 'the carrier' ? ` with ${escapeHtml(carrier)}` : ''}.`) +
    heading('Tracking') +
    (code ? p(`Tracking number: <strong>${escapeHtml(code)}</strong>`) : '') +
    (link
      ? p(`<a href="${escapeHtml(link)}" style="display:inline-block;background-color:${BRAND.forest};color:#F5F0E8;font-family:Georgia,serif;font-size:16px;font-weight:bold;padding:12px 28px;text-decoration:none;">Track your package</a>`)
      : '') +
    (!code && !link ? p(`The carrier has not posted a tracking number yet. If nothing has arrived in two weeks, reply to this email and I will chase it.`) : '') +
    p(`Mail usually takes a week or two.`) +
    (order.order_number ? p(`Order number: ${order.order_number}`) : '') +
    signature();
  return { subject: `Your copy of ${bookTitle(order)} shipped`, html: emailWrapperTransactional(body, 'order') };
}

function buildBookDeliveredEmail(order: OrderRow): { subject: string; html: string } {
  const item = order.product_label ? order.product_label : bookTitle(order);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`Your <strong>${escapeHtml(item)}</strong> was delivered today!`) +
    p(`If it is not where you expected, check with everyone at home first, then the porch, the side door `
      + `and anywhere else the mail carrier likes to hide things. Still nothing? Reply to this email and we `
      + `will sort it out together.`) +
    p(`If it arrived bent, misprinted or damaged, send me a photo today and I will replace it, no charge.`) +
    p(`Grab a cup of tea and start with the Introduction.${isBackToEden(order) ? ' I hope it changes the way you see.' : ''}`) +
    signature();
  return { subject: `Your copy of ${bookTitle(order)} is here`, html: emailWrapperTransactional(body, 'order') };
}

// ── Print-on-demand order emails ─────────────────────────────────────────────
// Written 2026-09-11 in the founder's voice, from her own pages and mail. Facts
// only from the code: the cancellation window equals Lulu's production delay;
// tracking comes from Lulu's SHIPPED status; MAIL transit is about two weeks.

// 2026-09-12, scholarship states: the confirmation is now an ITEMIZED receipt
// with the word "curriculum" on every line (see _shared/receipt.ts). `receipt` is
// loaded by the dispatcher from order_items; if it is missing (no items written,
// a DB hiccup) the old single line is the fallback, so the buyer still hears from
// us. The fallback is logged, because it is not scholarship-ready.
export function buildOrderConfirmationEmail(order: OrderRow, receipt: Receipt | null = null): { subject: string; html: string } {
  if (isBookOrder(order)) return buildBookOrderConfirmationEmail(order, receipt);
  const band = printBandName(order);
  const item = order.product_label ? order.product_label : `your ${band} set`;
  const amount = money(order.amount_total_cents);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`Thank you!! Your order is in and your books are about to be printed just for you.`) +
    offerConfirmationNote(order) +
    heading('Your order') +
    (order.order_number
      ? p(`Order number: <strong>${order.order_number}</strong><br>`
        + `Keep this one. It is how I find you fast if you ever need anything.`)
      : '') +
    (receipt
      ? renderReceiptHtml(receipt) +
        p(`<span style="font-size:14px;">Using a scholarship or education savings account? This receipt is itemized for your records, and Stripe also emails you a numbered invoice you can download as a PDF.</span>`)
      : p(`${item}${amount ? `: ${amount}, charged today` : ''}`)) +
    heading('What happens now') +
    p(`Because each set is printed for you and nobody else, there is a <strong>${PRINT_CANCEL_HOURS} hour pause</strong> `
      + `before printing starts. That is your window. If the address is wrong, if you meant two sets, if you `
      + `changed your mind, just reply to this email and I will fix it or refund you in full. Once printing `
      + `starts it cannot be changed.`) +
    p(`After that your books print, get packed and go in the mail, and you will get an email from me with `
      + `tracking the day they ship. Plan on about two to three weeks from today to your door.`) +
    p(`I am so glad you are starting. Week 1 is waiting for you.`) +
    signature();
  return { subject: `Your ${band} books are ordered${order.order_number ? ` (${order.order_number})` : ''}`, html: emailWrapperTransactional(body, 'order') };
}

/**
 * FPEA 2027 convention offer (2026-10-30), and since 2026-11-20 every print-gift
 * offer in sale-offers.ts (Back-to-School Week): one paragraph on the confirmation
 * of a printed order bought under the offer, naming the offer, the free shipping
 * and the gifted Starter download(s), which arrive in their own email. '' for every
 * other order, so their confirmation is unchanged.
 */
function offerConfirmationNote(order: OrderRow): string {
  const meta = order.raw?.metadata;
  const offer = printGiftOfferFromMetadata(meta);
  if (!offer || !offer.copy.confirmationLead) return '';
  const bands = parseGiftBands(meta.offer_gift_starters);
  const arrives = bands.length > 1 ? 'are on their way in separate emails' : 'is on its way in a separate email';
  return p(`${offer.copy.confirmationLead}, shipping is on me, and ${giftStarterPhrase(bands)} ${arrives}, so you can start this week while your books are printed.`);
}

export function buildShippedEmail(order: OrderRow): { subject: string; html: string } {
  if (isBookOrder(order)) return buildBookShippedEmail(order);
  const band = printBandName(order);
  const item = order.product_label ? order.product_label : `your ${band} set`;
  const notebookOnly = isNotebookOnlyOrder(order);
  const { carrier, code, link } = trackingBits(order);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`They are on the way!! Your <strong>${escapeHtml(item)}</strong> shipped today${carrier !== 'the carrier' ? ` with ${escapeHtml(carrier)}` : ''}.`) +
    partOfOrderNote(order) +
    p(SHIPPED_NOTE) +
    heading('Tracking') +
    (code ? p(`Tracking number: <strong>${escapeHtml(code)}</strong>`) : '') +
    (link
      ? p(`<a href="${escapeHtml(link)}" style="display:inline-block;background-color:${BRAND.forest};color:#F5F0E8;font-family:Georgia,serif;font-size:16px;font-weight:bold;padding:12px 28px;text-decoration:none;">Track your package</a>`)
      : '') +
    (!code && !link ? p(`The carrier has not posted a tracking number yet. If nothing has arrived in two weeks, reply to this email and I will chase it.`) : '') +
    (notebookOnly
      ? p(`Mail usually takes a week or two. When it lands, open the notebook to Week 1 right alongside the `
        + `Teacher's Guide.`)
      : p(`Mail usually takes a week or two. When the box lands, open the Teacher's Guide to Week 1 and read it `
        + `together at the table before you do anything else. That is the whole method.`)) +
    (order.order_number ? p(`Order number: ${order.order_number}`) : '') +
    signature();
  return {
    subject: notebookOnly ? `Your ${band} notebook shipped` : `Your ${band} books shipped`,
    html: emailWrapperTransactional(body, 'order'),
  };
}

export function buildDeliveredEmail(order: OrderRow): { subject: string; html: string } {
  if (isBookOrder(order)) return buildBookDeliveredEmail(order);
  const band = printBandName(order);
  const item = order.product_label ? order.product_label : `your ${band} set`;
  const notebookOnly = isNotebookOnlyOrder(order);
  const body =
    p(`Hi ${firstName(order)},`) +
    p(`Your <strong>${escapeHtml(item)}</strong> was delivered today!`) +
    partOfOrderNote(order) +
    (notebookOnly ? p(DELIVERED_NOTEBOOK_NOTE) : p(DELIVERED_NOTE) + p(DELIVERED_HERBS_NOTE)) +
    p(`If it is not where you expected, check with everyone at home first, then the porch, the side door `
      + `and anywhere else the mail carrier likes to hide things. Still nothing? Reply to this email and we `
      + `will sort it out together.`) +
    p(`If a book arrived bent, misprinted or damaged, send me a photo today and I will replace it, no charge.`) +
    p(notebookOnly ? `Week 1 starts whenever you are ready.` : `Now go find your first plant. Week 1 starts whenever you are ready.`) +
    signature();
  return {
    subject: notebookOnly ? `Your ${band} notebook is here` : `Your ${band} books are here`,
    html: emailWrapperTransactional(body, 'order'),
  };
}

/**
 * Refund confirmation (founder request 2026-09-17). Fires on the transition INTO
 * refunded, which only a FULL Stripe refund causes (charge.refunded with
 * charge.refunded === true; partial refunds leave the order alone). Stripe's own
 * refund receipts are switched OFF in the Dashboard, so this is the only notice
 * the buyer gets. Product-neutral on purpose: printed sets, preorders and digital
 * orders all reach this state.
 */
/** Extra facts a transition's messages may need that the order row does not carry. */
export interface TransitionContext {
  /** (2026-11-17, Lane 2 area 1 A7) Cents THIS refund returned (refund-amount.ts). After an
   *  earlier partial refund it is less than the order total, and the email says so. */
  refundCents?: number | null;
}

export function buildRefundEmail(order: OrderRow, refundCents: number | null = null): { subject: string; html: string } {
  const total = order.amount_total_cents;
  // After an earlier partial refund, the final (full) refund only returns the rest.
  const remainder = typeof refundCents === 'number' && refundCents > 0 && typeof total === 'number' && refundCents < total;
  const amount = money(remainder ? refundCents : total);
  // Digital orders collect no shipping name; fall back to the billing name.
  const billingFirst = String(order.raw?.customer_details?.name ?? '').trim().split(/\s+/)[0];
  const name = order.shipping_name ? firstName(order) : escapeHtml(billingFirst || 'there');
  const label = order.product_label ? escapeHtml(order.product_label) : '';
  const which = order.order_number
    ? `order <strong>${order.order_number}</strong>${label ? ` (${label})` : ''}`
    : (label ? `your ${label}` : 'your order');
  const body =
    p(`Hi ${name},`) +
    p(remainder && amount
      ? `Your refund is done! The remaining <strong>${amount}</strong> is on its way back to you for ${which}.`
      : `Your refund is done! ${amount ? `<strong>${amount}</strong> is` : 'Your money is'} on its way back to you for ${which}.`) +
    p(`It usually shows up in 5 to 10 business days, depending on your bank. If you paid with Klarna, `
      + `Afterpay or Affirm, they cancel any payments you have left and send back what you already paid.`) +
    p(`Didn't ask for this refund, or something looks off? Just reply to this email and I will sort it out.`) +
    p(`Thank you so much for giving us a try. You are always welcome back.`) +
    signature();
  return {
    subject: `Your refund is on its way${order.order_number ? ` (${order.order_number})` : ''}`,
    html: emailWrapperTransactional(body, order.is_preorder ? 'preorder' : 'order'),
  };
}

/** The refund email's name rule: digital orders collect no shipping name, so fall back to the
 *  billing name Stripe collected, else "there". */
function refundName(order: OrderRow): string {
  const billingFirst = String(order.raw?.customer_details?.name ?? '').trim().split(/\s+/)[0];
  return order.shipping_name ? firstName(order) : escapeHtml(billingFirst || 'there');
}

function whichOrder(order: OrderRow): string {
  const label = order.product_label ? escapeHtml(order.product_label) : '';
  return order.order_number
    ? `order <strong>${order.order_number}</strong>${label ? ` (${label})` : ''}`
    : (label ? `your ${label}` : 'your order');
}

/**
 * Partial refund (2026-10-15 lifecycle plan, section 2). A partial refund leaves the order
 * alone (stripe-webhook charge.refunded with charge.refunded === false), and until now the
 * buyer heard nothing, because Stripe's own refund receipts are off. `refundCents` is THIS
 * refund's amount, not the running total on the charge.
 */
export function buildPartialRefundEmail(order: OrderRow, refundCents: number): { subject: string; html: string } {
  const body =
    p(`Hi ${refundName(order)},`) +
    p(`<strong>${money(refundCents)}</strong> is on its way back to you for ${whichOrder(order)}.`) +
    p(`It usually shows up in 5 to 10 business days, depending on your bank. The rest of your order stays exactly as it is.`) +
    p(`Didn't expect this, or something looks off? Just reply to this email and I will sort it out.`) +
    signature();
  return {
    subject: `Part of your order was refunded${order.order_number ? ` (${order.order_number})` : ''}`,
    html: emailWrapperTransactional(body, 'order', { shopCard: false }),
  };
}

/**
 * The print shop (Lulu) cancelled the print job on its side (lulu-fulfillment.ts, CANCELED
 * that we did not ask for). The buyer has paid and nothing is printing; the founder is alerted
 * and either resubmits or refunds. Until now the buyer heard nothing. No promise of an outcome
 * or a date: the email says what happened, that Camila has it, and that a refund is theirs for
 * the asking.
 */
export function buildPrintCancelledEmail(order: OrderRow): { subject: string; html: string } {
  const body =
    p(`Hi ${refundName(order)},`) +
    p(`The print shop that prints our books cancelled the print job for ${whichOrder(order)}. Their note comes straight to me, and I will look into it right away.`) +
    p(`I will email you again as soon as I know more. If you would rather have your money back instead, just reply to this email and I will refund you in full.`) +
    p(`I am so sorry for the wait.`) +
    signature();
  return {
    subject: `A problem printing your order${order.order_number ? ` (${order.order_number})` : ''}`,
    html: emailWrapperTransactional(body, 'order', { shopCard: false }),
  };
}

export function buildOrderEmail(templateKey: string, order: OrderRow, receipt: Receipt | null = null, ctx: TransitionContext = {}): { subject: string; html: string } {
  switch (templateKey) {
    case 'preorder_confirmation': return buildPreorderConfirmationEmail(order);
    case 'order_confirmation': return buildOrderConfirmationEmail(order, receipt);
    case 'shipped': return buildShippedEmail(order);
    case 'delivered': return buildDeliveredEmail(order);
    case 'refund_confirmation': return buildRefundEmail(order, ctx.refundCents ?? null);
    default: throw new Error(`No email builder for template '${templateKey}'`);
  }
}

/**
 * The number order texts go to: the one the buyer typed next to the SMS consent box
 * (create-checkout stamps it into the Checkout Session metadata as sms_phone, "+1" and
 * 10 digits, and the session is stored on the order as raw). That box is where they
 * agreed to be texted, so it wins over the phone Stripe collects for the carrier.
 * Sessions created before the box had a number field carry no sms_phone and fall back
 * to the Stripe phone, as every order did before.
 */
export function smsNumberFor(order: OrderRow): string | null {
  const typed = order.raw?.metadata?.sms_phone;
  if (typeof typed === 'string' && typed.trim()) return typed.trim();
  return order.customer_phone || null;
}

export function orderSmsText(templateKey: string, order: OrderRow): string {
  const ref = order.order_number ? ` Order ${order.order_number}.` : '';
  const { carrier, code, link } = trackingBits(order);
  const band = printBandName(order);
  if (isBookOrder(order)) {
    switch (templateKey) {
      case 'order_received_sms':
        return `Thank you for your ${bookTitle(order)} order from The Eden Institute!${ref} Your payment went through today. Your book prints in ${PRINT_CANCEL_HOURS} hours; reply to your confirmation email before then to change anything. I will text you when it ships. Reply STOP to opt out.`;
      case 'shipped_sms':
        return `Your copy of ${bookTitle(order)} from The Eden Institute shipped today${carrier !== 'the carrier' ? ` with ${carrier}` : ''}!${link ? ` Track it: ${link}` : ''}${code ? ` (tracking ${code})` : ''} Reply STOP to opt out.`;
      case 'delivered_sms':
        return `Your copy of ${bookTitle(order)} from The Eden Institute was delivered today! Anything wrong with it, reply to your confirmation email and I will make it right. Reply STOP to opt out.`;
    }
  }
  switch (templateKey) {
    case 'preorder_received_sms':
      return preorderSmsText(order);
    case 'order_received_sms':
      return `Thank you for your ${band} order from The Eden Institute!${ref} Your payment went through today. Your books print in ${PRINT_CANCEL_HOURS} hours; reply to your confirmation email before then to change anything. I will text you when they ship. Reply STOP to opt out.`;
    case 'shipped_sms':
      // "from The Eden Institute": A2P 10DLC requires the brand name in every
      // message, and a reviewer reads these against the campaign samples.
      return `Your ${band} books from The Eden Institute shipped today${carrier !== 'the carrier' ? ` with ${carrier}` : ''}!${link ? ` Track them: ${link}` : ''}${code ? ` (tracking ${code})` : ''} Reply STOP to opt out.`;
    case 'delivered_sms':
      return `Your ${band} books from The Eden Institute were delivered today! Anything wrong with them, reply to your confirmation email and I will make it right. Reply STOP to opt out.`;
    default:
      throw new Error(`No SMS builder for template '${templateKey}'`);
  }
}

export function preorderSmsText(order: OrderRow): string {
  const ref = order.order_number ? ` Order ${order.order_number}.` : '';
  return `Thank you for your preorder from The Eden Institute (edeninstitute.health).${ref} Your card was charged today. We are aiming to ship ${SHIP_TARGET}, guaranteed on or before ${SHIP_GUARANTEE_TEXT}. You may cancel for a full refund any time before it ships. Reply STOP to opt out.`;
}

async function sendResendEmail(to: string, subject: string, html: string, templateKey: string, copy: string | null = null): Promise<string | null> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('RESEND_API_KEY missing');
  // UTM tags on every edeninstitute.health link (founder rule 2026-10-08, email-utm.ts).
  const tagged = tagEmailHtml(html, { medium: 'nurture', campaign: 'order_emails', content: templateKey });
  // `copy`: the scholarship program on a program-cart order (order-copy.ts); null everywhere else.
  const res = await sendWithCopy(copy, (cc) => fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to, ...(cc ? { cc: [cc] } : {}), reply_to: REPLY_TO, subject, html: tagged }),
  }), templateKey);
  if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
  const json = await res.json().catch(() => ({}));
  return (json && typeof json.id === 'string') ? json.id : null;
}

/**
 * Send a one-off order notice that is not a status transition (a partial refund, a print the
 * print shop cancelled), once. message_log is the guard: `templateKey` must be unique per
 * event (the partial refund carries the Stripe event id), and the row is keyed on the order's
 * CURRENT status, which these notices do not change. Never throws: the caller is a webhook
 * that has already done the real work.
 */
async function sendOrderNoticeOnce(
  db: Db,
  order: OrderRow,
  templateKey: string,
  built: { subject: string; html: string },
): Promise<'sent' | 'already_sent' | 'failed'> {
  const status = order.status as OrderStatus;
  try {
    if (await hasSentMessage(db, order.id, templateKey, status)) return 'already_sent';
  } catch (e) {
    console.error(`${templateKey}: message_log check failed, not sending:`, String(e));
    return 'failed';
  }
  let providerId: string | null = null;
  let ok = false;
  try {
    providerId = await sendResendEmail(order.customer_email, built.subject, built.html, templateKey.split(':')[0], copyEmailFor(order));
    ok = providerId !== null;
  } catch (e) {
    console.error(`order notice failed (${templateKey}):`, String(e));
    await captureException(e, { function: 'order-messages', template_key: templateKey, channel: 'email', order_id: order.id });
  }
  try {
    await logMessage(db, {
      order_id: order.id,
      channel: 'email',
      template_key: templateKey,
      triggered_by_status: status,
      status: ok ? 'sent' : 'failed',
      provider_id: providerId,
    });
  } catch (e) {
    console.error(`${templateKey}: message_log write failed:`, String(e));
  }
  return ok ? 'sent' : 'failed';
}

/** The partial-refund email, once per Stripe charge.refunded event. */
export function sendPartialRefundEmail(db: Db, order: OrderRow, refundCents: number, stripeEventId: string) {
  return sendOrderNoticeOnce(db, order, `partial_refund:${stripeEventId}`, buildPartialRefundEmail(order, refundCents));
}

/** The print-cancelled email, once per order. Its message_log row also tells nurture-emails
 *  to skip the refund note if the order is refunded afterwards (founder 2026-10-15). */
export const PRINT_CANCELLED_TEMPLATE = 'print_cancelled';
export function sendPrintCancelledEmail(db: Db, order: OrderRow) {
  return sendOrderNoticeOnce(db, order, PRINT_CANCELLED_TEMPLATE, buildPrintCancelledEmail(order));
}

// Messages registered per transition, keyed by the EDGE (from -> to) where the
// destination is reachable more than one way with different meanings:
//   paid -> ready_to_fulfill           = in-stock or print-on-demand purchase (order confirmation)
//   preorder_hold -> ready_to_fulfill  = preorder release (no message wired yet; Phase 2)
// The message_log idempotency key is unchanged: one successful send per
// (order, template_key, triggered_by_status).
interface MessageDef {
  channel: 'email' | 'sms';
  templateKey: string;
  /** Only fire when the transition came FROM this state. Omit = any source state. */
  from?: OrderStatus;
}
const REGISTRY: Partial<Record<OrderStatus, MessageDef[]>> = {
  preorder_hold: [
    { channel: 'email', templateKey: 'preorder_confirmation' },
    { channel: 'sms', templateKey: 'preorder_received_sms' },
  ],
  ready_to_fulfill: [
    { channel: 'email', templateKey: 'order_confirmation', from: 'paid' },
    { channel: 'sms', templateKey: 'order_received_sms', from: 'paid' },
  ],
  shipped: [
    { channel: 'email', templateKey: 'shipped' },
    { channel: 'sms', templateKey: 'shipped_sms' },
  ],
  delivered: [
    // Email FIRST, not SMS only: SMS consent defaults unchecked, so an SMS-only
    // delivered message would reach almost nobody. The email is also the record.
    { channel: 'email', templateKey: 'delivered' },
    { channel: 'sms', templateKey: 'delivered_sms' },
  ],
  // Email only: the one terminal state that tells the buyer something. cancelled
  // stays silent (it has no entry here).
  refunded: [
    { channel: 'email', templateKey: 'refund_confirmation' },
  ],
};

/**
 * When a replay lands on an order already at the destination, the source state is
 * gone. ready_to_fulfill is the only destination whose messages depend on it, and
 * is_preorder settles that: a preorder got there by release, anything else by paying.
 */
function inferFromStatus(order: OrderRow, toStatus: OrderStatus): OrderStatus | null {
  if (toStatus === 'ready_to_fulfill') return order.is_preorder ? 'preorder_hold' : 'paid';
  return null;
}

/**
 * Fire the messages bound to the transition INTO `toStatus` (filtered by the edge when
 * a definition names one), each guarded by message_log so a webhook replay never
 * double-sends. Terminal states fire only what the registry lists for them:
 * refunded sends the refund confirmation, cancelled sends nothing.
 */
export async function dispatchTransitionMessages(
  db: Db,
  order: OrderRow,
  toStatus: OrderStatus,
  fromStatus: OrderStatus | null = null,
  ctx: TransitionContext = {},
): Promise<void> {
  const from = fromStatus ?? inferFromStatus(order, toStatus);
  const defs = (REGISTRY[toStatus] ?? []).filter((d) => !d.from || d.from === from);
  for (const def of defs) {
    if (def.channel === 'sms' && !order.sms_consent) continue;
    if (def.channel === 'sms' && !smsNumberFor(order)) continue;
    if (await hasSentMessage(db, order.id, def.templateKey, toStatus)) continue;

    let providerId: string | null = null;
    let ok = false;
    try {
      if (def.channel === 'email') {
        // The receipt is only needed on the confirmation, and a failure to load it
        // must never cost the buyer their email: fall back and log it loudly.
        let receipt: Receipt | null = null;
        if (def.templateKey === 'order_confirmation') {
          try {
            receipt = await loadOrderReceipt(db, order);
          } catch (e) {
            console.error('order_confirmation: receipt load threw, sending unitemized:', String(e));
          }
          if (!receipt) console.error(`order_confirmation: NO itemized receipt for ${order.order_number ?? order.id}; sent the single-line fallback`);
        }
        const { subject, html } = buildOrderEmail(def.templateKey, order, receipt, ctx);
        providerId = await sendResendEmail(order.customer_email, subject, html, def.templateKey, copyEmailFor(order));
      } else {
        providerId = await sendSms(smsNumberFor(order), orderSmsText(def.templateKey, order));
      }
      ok = providerId !== null;
    } catch (e) {
      console.error(`order message failed (${def.templateKey}):`, String(e));
      await captureException(e, {
        function: 'order-messages',
        template_key: def.templateKey,
        channel: def.channel,
        order_id: order.id,
      });
    }
    await logMessage(db, {
      order_id: order.id,
      channel: def.channel,
      template_key: def.templateKey,
      triggered_by_status: toStatus,
      status: ok ? 'sent' : 'failed',
      provider_id: providerId,
    });
  }
}
