// supabase/functions/_shared/checkout-recovery.ts
//
// Abandoned-checkout recovery email (founder decision 2026-09-28).
//
// A shopper who starts Stripe Checkout, ticks Stripe's own promotional-consent
// checkbox, and leaves without paying gets ONE friendly reminder with Stripe's
// recovery link. No discount. Replies go to Camila (reply_to hello@).
//
// How it works end to end:
//   1. create-checkout calls applyCheckoutRecovery() on every payment-mode session
//      it creates for the main one-off, print and Back to Eden PDF paths (NOT the
//      closed preorder path, NOT subscriptions). That sets:
//        expires_at            = now + 3 hours (so "left" = the session expiring),
//        consent_collection    = { promotions: "auto" } (Stripe decides when to show
//                                 the checkbox; US merchants and US customers only),
//        after_expiration      = { recovery: { enabled, allow_promotion_codes } }.
//   2. When the session expires unpaid, Stripe fires checkout.session.expired with
//      after_expiration.recovery.url (valid 30 days) and consent.promotions.
//   3. stripe-webhook runs precheckExpiredSession() + decideCartRecovery() (pure,
//      tested here), sends buildCartRecoveryEmail(), and records every decision in
//      public.checkout_recoveries.
//
// Subscription sessions are deliberately left alone: the Stripe API reference and
// the abandoned-carts guide (docs.stripe.com, read 2026-09-28) document these params
// only with mode=payment examples and state no subscription support either way, so
// they stay off until verified in TEST mode.
//
// Voice rules: no em dashes. The body copy is founder-approved verbatim.

import { escapeHtml, safeHttpsUrl } from './html-escape.ts';
import { SELLER_ADDRESS, SELLER_LEGAL_NAME } from './receipt.ts';
import { isE2eMetadata } from './e2e-mode.ts';
import { captureException } from './sentry.ts';
import { cleanContactEmail } from './contact-email.ts';

/** Session lifetime. The reminder goes out when the session expires, ~3 hours after it started. */
export const CART_RECOVERY_EXPIRY_SECONDS = 3 * 60 * 60;

/** One reminder per address per this many days, across all sessions. */
export const CART_RECOVERY_COOLDOWN_DAYS = 30;

/** Reason recorded on the row while a send is in flight (claimed before sending). */
export const CART_RECOVERY_SENDING = 'send_in_progress';

// deno-lint-ignore no-explicit-any
type Params = Record<string, any>;

/**
 * Add the recovery params to a Checkout Session create-params object, in place.
 *
 * Call it LAST, right before stripe.checkout.sessions.create, because it reads the
 * final promo state: the recovered session offers the promotion-code field only
 * when the original did (allow_promotion_codes === true and no pre-applied
 * `discounts`). A no-op for anything that is not mode "payment".
 */
export function applyCheckoutRecovery<T extends Params>(params: T, nowMs: number = Date.now()): T {
  if (params.mode !== 'payment') return params;
  const hasDiscounts = Array.isArray(params.discounts) && params.discounts.length > 0;
  const allowPromo = params.allow_promotion_codes === true && !hasDiscounts;
  // deno-lint-ignore no-explicit-any
  const p = params as any;
  // Remember consent_collection exactly as it was, so the fallback can put it back.
  // (None of the three call sites sets one today; this keeps it right if one does.)
  ORIGINAL_CONSENT.set(params, {
    had: Object.prototype.hasOwnProperty.call(p, 'consent_collection'),
    value: p.consent_collection && typeof p.consent_collection === 'object' ? { ...p.consent_collection } : p.consent_collection,
  });
  p.expires_at = Math.floor(nowMs / 1000) + CART_RECOVERY_EXPIRY_SECONDS;
  p.consent_collection = { ...(p.consent_collection ?? {}), promotions: 'auto' };
  p.after_expiration = { recovery: { enabled: true, allow_promotion_codes: allowPromo } };
  return params;
}

// consent_collection as it was before applyCheckoutRecovery touched a params object.
const ORIGINAL_CONSENT = new WeakMap<object, { had: boolean; value: unknown }>();

/**
 * Undo applyCheckoutRecovery in place: no recovery, no promotional-consent box, and
 * Stripe's default 24-hour session lifetime again. Any consent_collection keys the
 * params carried BEFORE applyCheckoutRecovery (e.g. terms_of_service) are restored
 * exactly.
 */
export function stripCheckoutRecovery<T extends Params>(params: T): T {
  // deno-lint-ignore no-explicit-any
  const p = params as any;
  delete p.after_expiration;
  delete p.expires_at;
  const orig = ORIGINAL_CONSENT.get(params);
  if (orig) {
    if (orig.had) p.consent_collection = orig.value;
    else delete p.consent_collection;
  } else if (p.consent_collection && typeof p.consent_collection === 'object') {
    const { promotions: _drop, ...rest } = p.consent_collection;
    if (Object.keys(rest).length) p.consent_collection = rest;
    else delete p.consent_collection;
  }
  return params;
}

/**
 * True when Stripe refused the session because of the recovery params, e.g. in
 * TEST mode 2026-09-28: "To set `consent_collection.promotions`, please visit
 * https://dashboard.stripe.com/settings/checkout to agree to the Terms of Service."
 */
export function isRecoveryParamRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  // deno-lint-ignore no-explicit-any
  const e = err as any;
  const invalid = e.type === 'StripeInvalidRequestError' || e.rawType === 'invalid_request_error' ||
    e.raw?.type === 'invalid_request_error';
  if (!invalid) return false;
  const text = `${e.param ?? ''} ${e.raw?.param ?? ''} ${e.message ?? ''}`;
  return /consent_collection|after_expiration/.test(text);
}

/**
 * True when Stripe refused the session's `customer_email` (400 email_invalid,
 * param customer_email). Seen in TEST mode 2026-11-19 for addresses the site's old
 * loose check passed, e.g. "mom@example.com." or "mom@example.com,".
 */
export function isCustomerEmailRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  // deno-lint-ignore no-explicit-any
  const e = err as any;
  const invalid = e.type === 'StripeInvalidRequestError' || e.rawType === 'invalid_request_error' ||
    e.raw?.type === 'invalid_request_error';
  if (!invalid) return false;
  const code = e.code ?? e.raw?.code;
  const param = e.param ?? e.raw?.param;
  return code === 'email_invalid' && param === 'customer_email';
}

/**
 * Drop the buyer-typed email from a create-params object, in place: customer_email,
 * and the site box's metadata.email + reminder_consent (a reminder needs a usable
 * address, and the yes was given together with this one). Stripe's page then asks
 * for the email as it always did. Both metadata bags are cleaned, because for a
 * subscription create-checkout puts the bag under subscription_data.
 */
export function stripCustomerEmail<T extends Params>(params: T): T {
  // deno-lint-ignore no-explicit-any
  const p = params as any;
  delete p.customer_email;
  for (const bag of [p.metadata, p.subscription_data?.metadata]) {
    if (bag && typeof bag === 'object') {
      delete bag.email;
      delete bag[SITE_REMINDER_CONSENT_KEY];
    }
  }
  return params;
}

/**
 * The name at the top of Stripe's page ("Pay ..."). Without it Stripe shows the account's
 * business name, "Rooted in Faith Ventures LLC", which a family coming from edeninstitute.health
 * has never seen (2026-12-14: none of the 10 printed-set checkouts opened since Oct 1 was paid).
 * Top of the page only: Stripe keeps the LLC name in its terms and receipts.
 */
export const CHECKOUT_DISPLAY_NAME = 'The Eden Institute';

/** Put CHECKOUT_DISPLAY_NAME on a create-params object, in place. A name already set stays. */
export function applyCheckoutBrand<T extends Params>(params: T): T {
  // deno-lint-ignore no-explicit-any
  const p = params as any;
  p.branding_settings = { display_name: CHECKOUT_DISPLAY_NAME, ...(p.branding_settings ?? {}) };
  return params;
}

/** True when Stripe refused the session because of branding_settings. */
export function isBrandingRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  // deno-lint-ignore no-explicit-any
  const e = err as any;
  const invalid = e.type === 'StripeInvalidRequestError' || e.rawType === 'invalid_request_error' ||
    e.raw?.type === 'invalid_request_error';
  if (!invalid) return false;
  return /branding_settings/.test(`${e.param ?? ''} ${e.raw?.param ?? ''} ${e.message ?? ''}`);
}

/**
 * True when Stripe refused the session because of its pre-applied code. Seen for a coupon whose
 * applies_to covers nothing in the cart: "This coupon cannot be redeemed because it does not apply
 * to anything in this order." (recorded 2026-08-26, starter-credit.ts).
 */
export function isDiscountRejection(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  // deno-lint-ignore no-explicit-any
  const e = err as any;
  const invalid = e.type === 'StripeInvalidRequestError' || e.rawType === 'invalid_request_error' ||
    e.raw?.type === 'invalid_request_error';
  if (!invalid) return false;
  const param = String(e.param ?? e.raw?.param ?? '');
  return /^discounts/.test(param) || /coupon|promotion code/i.test(String(e.message ?? ''));
}

/**
 * A code that only came along from a link (?promo=), so the order may go on without it. Never a
 * Starter credit: that is the family's own $39, and its refusal must be seen, not swallowed.
 */
export function hasDroppableLinkCode(params: Params): boolean {
  return Array.isArray(params.discounts) && params.discounts.length > 0 && !params.metadata?.starter_credit_promo_id;
}

/** Take the link's code off a create-params object, in place, and show Stripe's own code box instead. */
export function stripLinkCode<T extends Params>(params: T): T {
  // deno-lint-ignore no-explicit-any
  const p = params as any;
  delete p.discounts;
  p.allow_promotion_codes = true;
  if (p.after_expiration?.recovery) p.after_expiration.recovery.allow_promotion_codes = true;
  for (const bag of [p.metadata, p.payment_intent_data?.metadata, p.subscription_data?.metadata]) {
    if (bag && typeof bag === 'object') {
      delete bag.affiliate_promo_code;
      delete bag.affiliate_promo_id;
    }
  }
  return params;
}

// Structural, so tests can pass a fake. The session type is read off the client's
// own create() (for stripe-node, Stripe.Response<Stripe.Checkout.Session>).
// deno-lint-ignore no-explicit-any
type CreateFn = (...args: any[]) => Promise<unknown>;
interface CheckoutSessionCreator {
  checkout: { sessions: { create: CreateFn } };
}
type CreatedSession<C extends CheckoutSessionCreator> = Awaited<ReturnType<C['checkout']['sessions']['create']>>;

/**
 * stripe.checkout.sessions.create with a fail-safe for the recovery params.
 *
 * Stripe refuses consent_collection.promotions until the account has accepted the
 * promotional-emails terms in Dashboard > Settings > Checkout (test and live may
 * each need it). Without this, every checkout on the three recovery paths would
 * fail. So: if Stripe rejects the session because of consent_collection or
 * after_expiration, strip ALL the recovery params (restoring the normal 24-hour
 * lifetime), report it loudly, and retry exactly once. Any other error, or a
 * failure on the retry, propagates unchanged.
 *
 * Same for the buyer-typed email (2026-11-19): the curriculum buy boxes' optional
 * email field (PR #756) reaches Stripe as customer_email, and a refused address
 * (400 email_invalid) used to fail the whole checkout. If Stripe refuses it, drop
 * the email and retry once, so an optional field can never block a purchase.
 *
 * Every session also gets the brand name (applyCheckoutBrand, 2026-12-14); if Stripe
 * refuses that, it is dropped and the session is retried.
 *
 * And a link's code (2026-12-14): the site remembers ?promo= for the whole visit, so a family who
 * followed a Starter-only code (EDENGIFT10) and then chose the printed set or the Back to Eden
 * download was refused with "Could not start checkout". Now the code is dropped and the order goes
 * on at full price, with Stripe's own code box showing (the Online Year has done this since 11/30).
 *
 * Each fallback runs at most once, in whichever order Stripe raises them, so the worst case is
 * five calls.
 */
export async function createCheckoutSessionWithRecovery<C extends CheckoutSessionCreator, T extends Params>(
  stripe: C,
  params: T,
  report: (err: unknown, context: Record<string, unknown>) => Promise<void> = captureException,
): Promise<CreatedSession<C>> {
  const create = (x: T) => stripe.checkout.sessions.create(x) as Promise<CreatedSession<C>>;
  applyCheckoutBrand(params);
  let recoveryStripped = false;
  let emailStripped = false;
  let brandStripped = false;
  let codeStripped = false;
  for (;;) {
    try {
      return await create(params);
    } catch (err) {
      if (!recoveryStripped && isRecoveryParamRejection(err)) {
        recoveryStripped = true;
        const message = err instanceof Error ? err.message : String(err);
        console.error(
          `create-checkout: CART RECOVERY DISABLED for this session because Stripe rejected the ` +
            `recovery params (${message}). Retrying once without them. Accept the promotional-emails ` +
            `terms at https://dashboard.stripe.com/settings/checkout to turn cart recovery back on.`,
        );
        try {
          await report(err, { function: 'create-checkout', step: 'cart_recovery_params_rejected' });
        } catch {
          // reporting must never block a checkout
        }
        stripCheckoutRecovery(params);
        continue;
      }
      if (!emailStripped && isCustomerEmailRejection(err)) {
        emailStripped = true;
        // The address itself stays out of the log (it is the buyer's typing).
        console.warn(
          'create-checkout: Stripe refused the customer_email the buyer typed (email_invalid); ' +
            'retrying once without it, so Stripe asks for the email on its own page.',
        );
        stripCustomerEmail(params);
        continue;
      }
      if (!brandStripped && isBrandingRejection(err)) {
        brandStripped = true;
        console.warn('create-checkout: Stripe refused branding_settings; retrying once without the brand name.');
        // deno-lint-ignore no-explicit-any
        delete (params as any).branding_settings;
        continue;
      }
      if (!codeStripped && hasDroppableLinkCode(params) && isDiscountRejection(err)) {
        codeStripped = true;
        console.warn(
          `create-checkout: Stripe refused the code from the link (${err instanceof Error ? err.message : String(err)}); ` +
            "retrying once without it, with Stripe's own code box showing.",
        );
        stripLinkCode(params);
        continue;
      }
      throw err;
    }
  }
}

// ── Webhook decision logic (pure) ──

/** The fields of an expired Checkout Session this feature reads. */
export interface ExpiredSessionLike {
  id: string;
  created?: number | null;
  metadata?: Record<string, unknown> | null;
  consent?: { promotions?: string | null } | null;
  customer_details?: { email?: string | null; name?: string | null } | null;
  customer_email?: string | null;
  after_expiration?: { recovery?: { url?: string | null } | null } | null;
}

export type Precheck =
  | { ok: false; reason: string; email: string | null; recoveryUrl: string | null }
  | { ok: true; email: string; recoveryUrl: string; firstName: string | null };

export function normalizeRecoveryEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? '').trim().toLowerCase();
  return e && e.includes('@') ? e : null;
}

/** First word of the Stripe billing name, or null. */
export function firstNameFrom(name: string | null | undefined): string | null {
  const first = (name ?? '').trim().split(/\s+/)[0];
  return first ? first : null;
}

/** Metadata key the site's own one-reminder box sets (CheckoutContact, 2026-11-18). */
export const SITE_REMINDER_CONSENT_KEY = 'reminder_consent';

/**
 * Session metadata for the optional email + one-reminder box on the curriculum buy
 * boxes (Spring Buying Season Plan move 1, founder "All 13: Do it" 2026-11-18).
 * The box hands create-checkout `email` and `reminder_consent`; this keeps a usable
 * email (loose check: Stripe does the real one) and records the yes only together
 * with an email. Nothing at all for a blank or malformed email.
 */
export function siteReminderMetadata(body: Record<string, unknown> | null | undefined): Record<string, string> {
  // The same Stripe-safe check the box itself uses (contact-email.ts, 2026-11-19).
  const email = cleanContactEmail(typeof body?.email === 'string' ? body.email : null);
  if (!email) return {};
  const out: Record<string, string> = { email };
  if (body?.reminder_consent === true || body?.reminder_consent === 'true') out[SITE_REMINDER_CONSENT_KEY] = 'true';
  return out;
}

/**
 * Rules that need only the session itself, in order:
 *   1. not a preorder session (preorders are closed permanently),
 *      and not an E2E test session;
 *   2. consent: Stripe's consent.promotions === "opt_in", OR (since 2026-11-18) the
 *      site's own one-reminder box (metadata reminder_consent "true") when Stripe
 *      recorded no choice. An explicit "opt_out" on Stripe's box always wins;
 *   3. an email (Stripe's, else the one the site passed in metadata.email), and an
 *      https recovery URL.
 */
export function precheckExpiredSession(session: ExpiredSessionLike, opts: { wired?: boolean } = {}): Precheck {
  const meta = session.metadata ?? {};
  const metaEmail = typeof meta.email === 'string' ? meta.email : null;
  const email = normalizeRecoveryEmail(session.customer_details?.email ?? session.customer_email ?? metaEmail);
  const rawUrl = session.after_expiration?.recovery?.url ?? null;
  const recoveryUrl = safeHttpsUrl(rawUrl);
  const fail = (reason: string): Precheck => ({ ok: false, reason, email, recoveryUrl: rawUrl });

  if (typeof meta.preorder_sku === 'string' && meta.preorder_sku) return fail('preorder_session');
  if (isE2eMetadata(meta)) return fail('e2e_session');
  // The wired quiz cart has its own reminder rules (24 h, 50/50 holdout); never the store's 3-hour one.
  // (opts.wired: the wired branch of the webhook runs these same rules for its own reminder.)
  if (meta.lookup_key === 'wired_cart' && !opts.wired) return fail('wired_session');
  const stripeConsent = session.consent?.promotions ?? null;
  const siteConsent = meta[SITE_REMINDER_CONSENT_KEY] === 'true';
  if (stripeConsent === 'opt_out') return fail('no_promotional_consent');
  if (stripeConsent !== 'opt_in' && !siteConsent) return fail('no_promotional_consent');
  if (!email) return fail('no_email');
  if (!rawUrl) return fail('no_recovery_url');
  if (!recoveryUrl) return fail('recovery_url_not_https');
  return { ok: true, email, recoveryUrl, firstName: firstNameFrom(session.customer_details?.name) };
}

/** What the webhook looked up about the address. */
export interface RecoveryFacts {
  /** An order or paid payment for this email since the expired session was created. */
  alreadyPurchased: boolean;
  /** A recovery email went (or is going) to this email in the last 30 days. */
  recentlySent: boolean;
  /** waitlist_signups.unsubscribed_at set on any row: global unsubscribe, hard bounce or complaint. */
  globallySuppressed: boolean;
  /** email_list_unsubscribes row for list 'cart'. */
  listUnsubscribed: boolean;
}

/** Rules 3-5. Returns the skip reason, or null to send. */
export function decideCartRecovery(facts: RecoveryFacts): string | null {
  if (facts.alreadyPurchased) return 'already_purchased';
  if (facts.recentlySent) return 'recently_sent';
  if (facts.globallySuppressed) return 'globally_suppressed';
  if (facts.listUnsubscribed) return 'unsubscribed_cart';
  return null;
}

/** Stripe line-item descriptions, trimmed, de-blanked, at most 10. */
export function recoveryItemNames(lines: Array<{ description?: string | null }> | null | undefined): string[] {
  return (lines ?? [])
    .map((l) => (l?.description ?? '').trim())
    .filter((d) => d.length > 0)
    .slice(0, 10);
}

// ── The email ──

export const CART_RECOVERY_SUBJECT = 'You left something in your cart';

const BRAND = {
  bgOuter: '#F5F0E8',
  bgBody: '#FFFFFF',
  forest: '#2C3E2D',
  text: '#3D3832',
  gold: '#C5A44E',
  footerText: '#6B6560',
};

function para(inner: string, extra = ''): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:0 0 16px 0;${extra}">${inner}</p>`;
}

function button(label: string, href: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${href}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">${label}</a>
</td></tr></table>
</td></tr></table>`;
}

/**
 * Build the reminder. `{{UNSUB_URL}}` appears exactly once in the HTML and once in
 * the text; the sender swaps it with applyUnsub(..., 'cart').
 */
export function buildCartRecoveryEmail(input: {
  firstName: string | null;
  items: string[];
  recoveryUrl: string;
}): { subject: string; html: string; text: string } {
  const greeting = input.firstName ? `Hi ${input.firstName},` : 'Hi there,';
  const href = escapeHtml(input.recoveryUrl);
  const items = input.items.filter((i) => i.trim().length > 0);
  const postal = `${SELLER_LEGAL_NAME} &middot; ${SELLER_ADDRESS}`;

  const intro = "It looks like you started an order and didn't get to finish. No pressure at all. Here's a link to pick up right where you left off:";
  const after = 'This link works for 30 days. If something went wrong at checkout or you have a question first, just reply to this email and it comes straight to me.';

  const itemBlock = items.length
    ? para(items.map((i) => `<em>${escapeHtml(i)}</em>`).join('<br>'))
    : '';

  const body =
    para(escapeHtml(greeting)) +
    para(escapeHtml(intro)) +
    itemBlock +
    button('Finish my order', href) +
    para(escapeHtml(after)) +
    `<p style="font-family:Georgia,serif;font-size:16px;color:${BRAND.text};font-weight:bold;margin:24px 0 0 0;">Camila</p>
<p style="font-family:Georgia,serif;font-size:14px;color:${BRAND.text};margin:4px 0 0 0;">The Eden Institute</p>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:${BRAND.bgOuter};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${BRAND.bgOuter};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:${BRAND.bgBody};border-radius:8px;overflow:hidden;">
<tr><td style="background-color:${BRAND.forest};padding:24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="text-align:center;font-family:Georgia,serif;font-size:13px;font-weight:bold;letter-spacing:4px;color:${BRAND.gold};text-transform:uppercase;">THE EDEN INSTITUTE</td></tr>
<tr><td style="height:8px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="text-align:center;font-family:Georgia,serif;font-size:14px;color:#FFFFFF;font-style:italic;">Back to Eden. Back to Truth.</td></tr>
</table>
</td></tr>
<tr><td style="padding:32px 28px;">${body}</td></tr>
<tr><td style="background-color:${BRAND.bgOuter};padding:20px 28px;">
<p style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerText};text-align:center;margin:0 0 8px 0;">You are receiving this because you started a checkout with us and said yes to emails.</p>
<p style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerText};text-align:center;margin:0 0 8px 0;">Prefer not to get checkout reminders? <a href="{{UNSUB_URL}}" style="color:${BRAND.footerText};text-decoration:underline;">Unsubscribe</a>.</p>
<p style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerText};text-align:center;margin:0;">${postal}</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    greeting,
    '',
    intro,
    '',
    ...(items.length ? [...items, ''] : []),
    `Finish my order: ${input.recoveryUrl}`,
    '',
    after,
    '',
    'Camila',
    'The Eden Institute',
    '',
    '--',
    'You are receiving this because you started a checkout with us and said yes to emails.',
    'Unsubscribe from checkout reminders: {{UNSUB_URL}}',
    `${SELLER_LEGAL_NAME}, ${SELLER_ADDRESS}`,
  ].join('\n');

  return { subject: CART_RECOVERY_SUBJECT, html, text };
}
