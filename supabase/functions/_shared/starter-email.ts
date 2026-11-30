// supabase/functions/_shared/starter-email.ts
//
// The Starter Unit delivery email. Pure rendering, no I/O, so the copy can be
// unit-tested and previewed without sending anything.
//
// COPY RULES OBSERVED HERE:
//   - No em dashes anywhere in customer-facing text (house rule).
//   - The product is a STARTER UNIT, never a "sample", "lite", "preview" or
//     "partial". It is six complete weeks, not a fraction of something better.
//   - The plant cards are described as print-exclusive because they are made for
//     hands, stated as a design decision rather than an omission.
//
// STRUCTURE MATCHES partner-welcome: OUTLINED buttons, not filled. Gmail's
// compose editor strips background-color from pasted HTML but keeps color and
// border, so a solid button renders as invisible cream-on-white in a draft. These
// are sent rather than drafted so it would survive either way, but keeping one
// button style across every Eden email is worth more than the fill.

import { STARTER_BANDS, STARTER_LICENSE_LINE, StarterBand } from './starter-config.ts';
import { Receipt, renderReceiptHtml, renderReceiptText } from './receipt.ts';
import { escapeHtml } from './html-escape.ts';
import { saleOfferById, type SaleOfferId } from './sale-offers.ts';
import { STARTER_GIFT_ID } from './starter-gift.ts';

export interface StarterEmailModel {
  firstName: string | null;
  email: string;
  creditCode: string | null;
  downloadToken: string;
  /**
   * The itemized receipt (2026-09-12, scholarship states). Optional so a missing
   * order row can never block a buyer's files; the fulfiller logs when it is null.
   */
  receipt?: Receipt | null;
  /**
   * Which band was bought (2026-09-23). Omitted means Sprouts, and the Sprouts
   * email is unchanged character for character. The only band words in this
   * email come from STARTER_BANDS, so a Seedlings buyer never reads "Sprouts".
   */
  band?: StarterBand;
  /**
   * FPEA 2027 (2026-10-30): set when this Starter was GIFTED with a printed set
   * bought under the FPEA convention offer (fpea-offer.ts). The email then says so,
   * points at the printed order instead of selling it, and drops the refund line
   * (nothing was paid for it). Omitted means the normal email, byte for byte.
   *
   * STARTER_GIFT_ID (2026-11-03, starter-gift.ts): a Starter Camila gave someone,
   * with no purchase at all. Gift wording, no refund line, no sell-the-print block.
   *
   * 2026-11-20: any print-gift offer id in sale-offers.ts works like FPEA's, and the
   * thank-you sentence names that offer (Back-to-School Week, say).
   */
  gift?: SaleOfferId | typeof STARTER_GIFT_ID;
}

// 2026-11-22: the credit now comes off the printed sets (founder decision), so this email names the family's own
// code again, in the printed-year block (creditLine below, wording approved on her review page that day).
// History: 2026-09-12 to 2026-11-22 the code was minted but not mentioned, because it only fit the off-sale kit.
// The printed-year link is per band now (STARTER_BANDS[band].printSetUrl). For
// Sprouts it is still https://edeninstitute.health/books.
const RETURNS_URL = 'https://edeninstitute.health/returns';

function para(text: string): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.8;color:#1C3A2E;margin:0 0 16px 0;">${text}</p>`;
}

function ctaButton(label: string, url: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:7px 0;">
<a href="${url}" target="_blank" style="display:inline-block;border:2px solid #1C3A2E;color:#1C3A2E;font-family:Georgia,serif;font-size:14px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;text-decoration:none;padding:14px 30px;">${label}</a>
</td></tr></table>`;
}

function rule(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid #C9A84C;font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr></table>`;
}

function sectionLabel(text: string): string {
  return `<p style="font-family:Georgia,serif;font-size:12px;font-weight:bold;letter-spacing:3px;color:#8A6D1F;text-transform:uppercase;margin:0 0 18px 0;">${text}</p>`;
}

export function renderStarterDeliveryEmail(m: StarterEmailModel): {
  subject: string;
  html: string;
  text: string;
} {
  const greeting = m.firstName ? `${m.firstName},` : 'Hello,';
  const cfg = STARTER_BANDS[m.band ?? 'sprouts'];
  const printSetUrl = cfg.printSetUrl;

  // ONE link, to a page, and it never expires.
  //
  // This email used to carry three signed URLs pointing straight at the PDFs.
  // Two things were wrong with that. They lapsed after seven days, so the email
  // a buyer kept became useless and the way back was a sentence of small grey
  // text. And a raw PDF link is exactly what a mail app's embedded browser
  // cannot handle: on 2026-09-05 a buyer tapped hers, got a white screen, and
  // reasonably concluded the product was broken. It was not. The files were
  // perfect and the link resolved to a valid 13 MB PDF when fetched outside her
  // mail app.
  //
  // A page can explain itself. A PDF cannot.
  const downloadsUrl = `https://edeninstitute.health/starter/downloads?t=${encodeURIComponent(m.downloadToken)}`;

  // A band whose printed year is not on sale yet (Seedlings, 2026-09-23) gets an
  // honest sentence and no button, rather than a link to another band's books.
  // FPEA 2027 gift (see the model). Every gift-only string sits behind `gift`, so
  // the normal email below renders exactly as it did before.
  // A founder gift (STARTER_GIFT_ID) shares the FPEA gift's subject and drops the same
  // refund line, but has no printed order to point at and nothing to sell.
  // The offer's own thank-you ("Thank you for your order at the FPEA convention!").
  const offerThanks = m.gift && m.gift !== STARTER_GIFT_ID ? saleOfferById(m.gift)?.copy.giftEmailThanks ?? null : null;
  const offerGift = offerThanks !== null;
  const founderGift = m.gift === STARTER_GIFT_ID;
  const gift = offerGift || founderGift;
  const founderGiftIntro = `This one is a gift from me: the first nine weeks of Eden's Table, ${cfg.bandName}, free.`;
  const intro = offerGift
    ? `${offerThanks} As promised, here are the first nine weeks of Eden's Table, ${cfg.bandName}, free, so you can start this week while your printed books are being made. Everything you need to start teaching is in these three files.`
    : founderGift
    ? `${founderGiftIntro} Everything you need to start teaching is in these three files.`
    : `Here are your first nine weeks of Eden's Table, ${cfg.bandName}. Everything you need to start teaching is in these three files.`;
  const giftBlock = `
${rule()}
${sectionLabel('Your printed books')}
${para(`Your printed order has its own confirmation email. Printing begins 48 hours after you ordered, and I will email you tracking the day it ships. Plan on about two to three weeks to your door.`)}
`;

  // 2026-11-22 (founder review page, 'Use this'): the family's own $39 code, word for word as approved. Only a
  // family-paid Starter has one (scholarship/ESA and gift Starters pass creditCode null), and only in the
  // printed-year block (a gift Starter's email has no sell-the-print block at all).
  const creditLine = m.creditCode && printSetUrl && !offerGift && !founderGift
    ? {
      before: `Your $39 credit: when you order the printed ${cfg.bandName} year, enter `,
      code: m.creditCode,
      // 2026-11-30 (her review page VWPzq4dVVrTMfbToeSpXKr, card 4, "Use this one"): the credit also names the same
      // band's Online Year (#862: the credit counts toward it, first year $110).
      after: ` in the promotion code box at checkout and $39 comes off. It works once and never expires. It also works if you order the Sprouts and Seedlings printed sets together, or on the ${cfg.bandName} Online Year, which makes your first year $110.`,
    }
    : null;
  const creditBlock = offerGift ? giftBlock : founderGift ? '' : printSetUrl
    ? `
${rule()}
${sectionLabel('When you want the rest of the year')}
${para(`These are the first nine weeks of the 36-week year. The other twenty-seven are finished too, and the whole year is printed to order: the Teacher's Guide, the Student Notebook and the whole Read-Aloud storybook, at your door in about two to three weeks. There is no hurry at all, and nothing here stops working if you never buy it.`)}
${creditLine ? para(escapeHtml(creditLine.before) + `<strong>${escapeHtml(creditLine.code)}</strong>` + escapeHtml(creditLine.after)) + '\n' : ''}${ctaButton('See the printed year', printSetUrl)}
`
    : `
${rule()}
${sectionLabel('When you want the rest of the year')}
${para(`These are the first nine weeks of the 36-week year. The printed ${cfg.bandName} year, with the Teacher's Guide, the Student Notebook and the whole Read-Aloud storybook, is being finished now. There is no hurry at all, and nothing here stops working if you never buy it.`)}
`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Your Eden's Table Starter Unit</title></head>
<body style="margin:0;padding:0;background-color:#F5F0E8;font-family:Georgia,serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F0E8;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E8E3DA;">
<tr><td style="background-color:#1C3A2E;padding:28px 20px;text-align:center;">
<span style="font-family:Georgia,serif;font-size:13px;font-weight:bold;letter-spacing:4px;color:#C9A84C;">THE EDEN INSTITUTE</span>
</td></tr>
<tr><td style="padding:34px 36px;">
${para(escapeHtml(greeting))}
${para(intro)}

${sectionLabel('Your downloads')}
${para(`Your Teacher's Guide, Student Notebook and Read-Aloud Storybook are waiting on one page:`)}
${ctaButton('Open your downloads', downloadsUrl)}
${para(`<span style="font-size:14px;color:#5A6B5F;">Save this email. That link does not expire, so you can come back to it any time, on any device.</span>`)}
${para(`<span style="font-size:14px;color:#5A6B5F;"><strong>If a file opens as a blank white screen</strong>, you are not doing anything wrong. Some email apps open links in a small built in browser that cannot display a PDF. Press and hold the link instead of tapping it, choose Open in Safari or Open in Chrome, and it will open properly. Opening this email on a computer works too.</span>`)}
${creditBlock}
${m.receipt ? `${rule()}
${sectionLabel('Your receipt')}
${renderReceiptHtml(m.receipt)}
${para(`<span style="font-size:14px;color:#5A6B5F;">Using a scholarship or education savings account? This receipt is itemized for your records, and Stripe also emails you a numbered invoice you can download as a PDF.</span>`)}` : ''}
${rule()}
${para(`<span style="font-size:14px;color:#5A6B5F;">${STARTER_LICENSE_LINE} If you teach a co-op or a classroom, reply to this email and we will sort out the right licence for you.</span>`)}
${gift ? '' : para(`<span style="font-size:14px;color:#5A6B5F;">Because this is a digital download, it is not refundable. Our full policy is <a href="${RETURNS_URL}" style="color:#1C3A2E;">here</a>.</span>`)}
${para(`Grace and health,`)}
${para(`<strong>Camila</strong><br><span style="font-size:14px;">The Eden Institute</span>`)}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    greeting,
    '',
    offerGift
      ? `${offerThanks} As promised, here are the first nine weeks of Eden's Table, ${cfg.bandName}, free, so you can start this week while your printed books are being made.`
      : founderGift
      ? founderGiftIntro
      : `Here are your first nine weeks of Eden's Table, ${cfg.bandName}.`,
    '',
    "Your Teacher's Guide, Student Notebook and Read-Aloud Storybook are on one page:",
    downloadsUrl,
    '',
    'Save this email. That link does not expire, so you can come back to it any time, on any device.',
    '',
    'If a file opens as a blank white screen, you are not doing anything wrong. Some email apps open links in a small built in browser that cannot display a PDF. Press and hold the link instead of tapping it, choose Open in Safari or Open in Chrome, and it will open properly. Opening this email on a computer works too.',
    '',
    ...(founderGift
      ? []
      : offerGift
      ? [
        'Your printed books: your printed order has its own confirmation email. Printing begins 48 hours after you ordered, and I will email you tracking the day it ships. Plan on about two to three weeks to your door.',
      ]
      : printSetUrl
      ? [
        'When you want the rest of the year: the other twenty-seven weeks are finished and the whole year is printed to order, at your door in about two to three weeks.',
        ...(creditLine ? [creditLine.before + creditLine.code + creditLine.after] : []),
        `See the printed year: ${printSetUrl}`,
      ]
      : [
        `When you want the rest of the year: the printed ${cfg.bandName} year is being finished now. There is no hurry at all.`,
      ]),
    '',
    ...(m.receipt ? [renderReceiptText(m.receipt), ''] : []),
    STARTER_LICENSE_LINE,
    'If you teach a co-op or a classroom, reply to this email and we will sort out the right licence for you.',
    '',
    ...(gift
      ? []
      : [`Because this is a digital download, it is not refundable. Full policy: ${RETURNS_URL}`, '']),
    'Grace and health,',
    'Camila',
    'The Eden Institute',
  ].join('\n');

  const subject = gift ? `Your free ${cfg.bandName} Starter Unit is ready` : "Your Eden's Table Starter Unit is ready";
  return { subject, html, text };
}
