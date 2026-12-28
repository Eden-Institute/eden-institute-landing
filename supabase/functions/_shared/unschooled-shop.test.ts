// Unschooled by Design on the book shop rails (2026-12-28): its own band, switch, pages and words, and nothing
// about Back to Eden changes. Run: deno test --allow-env --allow-read supabase/functions/_shared/unschooled-shop.test.ts
import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  checkCartBands, isBookBand, luluBookByKey, luluLineExternalId, luluProductBySku, normalizeLuluBand,
  parseLuluLineExternalId, printableProblems, printBandForOrder, printBandNameForOrder,
} from './lulu-config.ts';
import { likelyNeedsGround, printShippingCents } from './print-pricing.ts';
import { buildDeliveredEmail, buildOrderConfirmationEmail, buildShippedEmail, orderSmsText } from './order-messages.ts';
import { BOOK_RECEIPT_NAMES, bookDigitalReceipt, renderReceiptHtml } from './receipt.ts';
import { BOOK_DIGITAL, BOOK_LINES, bookDownloadUrl, bookShopLive, renderBookDeliveryEmail, ubdShopLive } from './book-shop.ts';
import { giftBandsForSkus } from './sale-offers.ts';
import { buildUnschooledIntroEmail } from './welcome-email-templates.ts';
import { OrderRow } from './order-db.ts';

const SKU = 'ubd_paperback_print';
const files = { interior_url: 'https://x.test/i.pdf', cover_url: 'https://x.test/c.pdf', printable_id: null, pod_package_id: null, page_count: null };
const bteRows = ['pb', 'sj', 'sg'].map((book_key) => ({ band: 'bte', book_key, ...files }));
const order = (lookup_key: string, product_label: string | null = null): OrderRow => ({
  id: 'o1', order_number: 'ET-9001', customer_email: 'reader@example.com', shipping_name: 'Ruth Reader',
  lookup_key, product_label, amount_total_cents: 2499, tracking_number: '9400', shipping_carrier: 'USPS', tracking_url: 'https://tools.usps.com/x',
// deno-lint-ignore no-explicit-any
} as any);

Deno.test('its own band, printed from its own file', () => {
  assertEquals(normalizeLuluBand('ubd'), 'ubd');
  assert(isBookBand('ubd') && isBookBand('bte'));
  assertFalse(isBookBand('sprouts') || isBookBand('seedlings'));
  assertEquals(printBandForOrder({ lookup_key: SKU }), 'ubd');
  assertEquals(printBandNameForOrder({ lookup_key: SKU }), 'Unschooled by Design');
  assertEquals(luluProductBySku(SKU)?.books, ['pb']);
  assertEquals(luluBookByKey('pb', 'ubd')?.pageCount, 274);
  assertEquals(luluBookByKey('pb', 'bte')?.pageCount, 186);
  assertEquals(parseLuluLineExternalId(luluLineExternalId('ubd', 'pb')), { band: 'ubd', key: 'pb' });
});

Deno.test('with no print files it is refused, and Back to Eden still prints', () => {
  const rows = [...bteRows, { band: 'ubd', book_key: 'pb', ...files, interior_url: null, cover_url: null }];
  assertEquals(printableProblems('bte', rows), []);
  assertEquals(printableProblems('ubd', rows), ['ubd/pb: missing interior_url, cover_url']);
  assertEquals(printableProblems('ubd', bteRows), ['ubd/pb: no lulu_printables row']);
});

Deno.test('no shipping is set, so there is no shipping amount to charge (checkout refuses)', () => {
  // When Camila sets it, add the rule to SHIPPING_RULES and put her figure here.
  assertEquals(printShippingCents([{ sku: SKU, qty: 1 }]), null);
  assertFalse(likelyNeedsGround([{ sku: SKU, qty: 10 }]));
  assertEquals(printShippingCents([{ sku: 'bte_paperback_print', qty: 1 }]), 800);
  assertEquals(printShippingCents([{ sku: 'bte_paperback_print', qty: 3 }]), 1050);
});

Deno.test('it never shares an order with Back to Eden or the curriculum', () => {
  assertEquals(checkCartBands([SKU]), { ok: true, bands: ['ubd'] });
  for (const other of ['bte_paperback_print', 'sprouts_print_set', 'both_bands_print_set']) {
    const r = checkCartBands([SKU, other]);
    assert(!r.ok && r.code === 'PRINT_MIXED_BANDS' && r.error.startsWith('Unschooled by Design checks out on its own'), other);
  }
  const old = checkCartBands(['bte_paperback_print', 'sprouts_print_set']);
  assert(!old.ok && old.error.startsWith('The Sprouts and Seedlings sets check out separately'));
  assertEquals(giftBandsForSkus([SKU]), []);
});

Deno.test('two switches: neither book opens the other', () => {
  const was = [Deno.env.get('BOOK_SHOP_LIVE'), Deno.env.get('UBD_SHOP_LIVE')];
  try {
    Deno.env.set('BOOK_SHOP_LIVE', 'true');
    Deno.env.delete('UBD_SHOP_LIVE');
    assertEquals([bookShopLive(), ubdShopLive(), BOOK_LINES.bte.live(), BOOK_LINES.ubd.live()], [true, false, true, false]);
    Deno.env.set('UBD_SHOP_LIVE', 'true');
    Deno.env.delete('BOOK_SHOP_LIVE');
    assertEquals([BOOK_LINES.bte.live(), BOOK_LINES.ubd.live()], [false, true]);
  } finally {
    ['BOOK_SHOP_LIVE', 'UBD_SHOP_LIVE'].forEach((k, i) => was[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, was[i]!));
  }
  assertEquals(BOOK_LINES.ubd.notLive.code, 'UBD_SHOP_NOT_LIVE');
});

Deno.test('create-checkout asks the right switch and returns to the right page, print and PDF', async () => {
  const src = (await Deno.readTextFile(new URL('../create-checkout/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  const gate = 'if (!bookLine.live() && !isAdminTest) {';
  const printGate = 'if (bookLine && !bookLine.live() && !isAdminTest) {';
  assertEquals(src.split(gate).length - 1, 1);
  assertEquals(src.split(printGate).length - 1, 1);
  assertFalse(/bookShopLive|BOOK_THANK_YOU|BOOK_PAGE\b/.test(src), 'a Back to Eden constant is still hard coded');
  const print = src.slice(src.indexOf('async function handlePrintCheckout'), src.indexOf('async function handleBookDigitalCheckout'));
  assert(print.indexOf(printGate) > 0 && print.indexOf(printGate) < print.indexOf('adminClient'), 'print switch before any lookup or charge');
  const digital = src.slice(src.indexOf('async function handleBookDigitalCheckout'));
  assert(digital.indexOf(gate) < digital.indexOf('stripe.prices.list'), 'PDF switch before Stripe');
  assertEquals(BOOK_LINES.bte.thankYou, 'https://edeninstitute.health/back-to-eden/thank-you');
  assertEquals(BOOK_LINES.bte.cancelUrl, 'https://edeninstitute.health/back-to-eden?checkout=cancelled#editions');
  assertEquals(BOOK_LINES.ubd.thankYou, 'https://edeninstitute.health/unschooled-by-design/thank-you');
  assertEquals(BOOK_LINES.ubd.cancelUrl, 'https://edeninstitute.health/unschooled-by-design?checkout=cancelled#editions');
});

const messages = (o: OrderRow) => [
  buildOrderConfirmationEmail(o), buildShippedEmail(o), buildDeliveredEmail(o),
].flatMap((m) => [m.subject, m.html]).concat(['order_received_sms', 'shipped_sms', 'delivered_sms'].map((k) => orderSmsText(k, o))).join('\n')
  // The footer's social links, the seller's brand line and the letterhead motto.
  .replace(/EdensTableHomeschoolCurriculum|edenstablehomeschoolcurriculum|Eden's Table Homeschool Curriculum|Back to Eden\. Back to Truth\./g, '');

Deno.test('order emails and texts name this book, never Back to Eden or the curriculum', () => {
  for (const o of [order(SKU), order(SKU, 'Unschooled by Design, Paperback')]) {
    const text = messages(o);
    for (const s of ['Your copy of Unschooled by Design is ordered (ET-9001)', 'Your copy of Unschooled by Design shipped', 'Your copy of Unschooled by Design is here', 'your Unschooled by Design order']) assert(text.includes(s), s);
    for (const bad of ['Back to Eden', 'Sprouts', 'Seedlings', 'Week 1', 'urriculum', 'everything I teach began', '—', 'undefined']) assertFalse(text.includes(bad), bad);
  }
});

Deno.test('Back to Eden messages keep every word', () => {
  const text = messages(order('bte_paperback_print'));
  for (const s of [
    'your copy of <em>Back to Eden</em> is about to be printed just for you.',
    'This book is where everything I teach began. I am so glad it is coming to you.',
    'Grab a cup of tea and start with the Introduction. I hope it changes the way you see.',
    'Thank you for your Back to Eden order from The Eden Institute!',
    'Your copy of Back to Eden from The Eden Institute was delivered today!',
  ]) assert(text.includes(s), s);
  assertFalse(text.includes('Unschooled'));
});

Deno.test('the PDF: price, pages, receipt and delivery email', () => {
  const b = BOOK_DIGITAL.ubd_paperback_digital;
  assertEquals([b.lookupKey, b.retailCents, b.pages, b.line], ['ubd_paperback_digital', 1499, 275, 'ubd']);
  const token = 'a'.repeat(64);
  assertEquals(bookDownloadUrl(token), `https://edeninstitute.health/back-to-eden/download?t=${token}`);
  const receipt = bookDigitalReceipt({ order_number: 'ET-9002', amount_total_cents: 1499, tax_cents: 0, raw: { amount_subtotal: 1499, total_details: {} } }, b.sku);
  assert(renderReceiptHtml(receipt).includes('Unschooled by Design'));
  assert(BOOK_RECEIPT_NAMES[SKU].includes('paperback'));
  const m = renderBookDeliveryEmail({ firstName: 'Ruth', email: 'r@example.com', book: b, downloadToken: token, receipt });
  assertEquals(m.subject, 'Your copy of Unschooled by Design is ready');
  for (const body of [m.html, m.text]) {
    assert(body.includes(`https://edeninstitute.health/unschooled-by-design/download?t=${token}`));
    assertFalse(body.replaceAll('Back to Eden. Back to Truth.', '').includes('Back to Eden'));
    assertFalse(body.includes('—'));
  }
  assertFalse(m.html.includes('print a chapter at a time'));
  const bte = renderBookDeliveryEmail({ firstName: 'Ruth', email: 'r@example.com', book: BOOK_DIGITAL.bte_study_guide_digital, downloadToken: token });
  assertEquals(bte.subject, 'Your copy of Back to Eden is ready');
  assert(bte.html.includes('buying <em>Back to Eden</em>') && bte.html.includes('print a chapter at a time'));
});

Deno.test('the free Introduction email says the book is ready only once it is on sale', () => {
  const before = buildUnschooledIntroEmail('Jane').html;
  const after = buildUnschooledIntroEmail('Jane', { onSale: true }).html;
  assert(before.includes('comes out in 2027') && before.includes('I will email you the day it is ready'));
  assert(after.includes('THE BOOK IS READY') && !after.includes('2027') && !after.includes('the day it is ready'));
  assertFalse(/preorder|\$\d|—/i.test(after));
});
