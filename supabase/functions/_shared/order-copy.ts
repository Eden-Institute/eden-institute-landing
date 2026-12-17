// supabase/functions/_shared/order-copy.ts
//
// The second address on an order (2026-12-14, Camila: the West Virginia Hope Scholarship people
// need a cart where "there needs to be a way to add 2 email addresses ... so both emails get
// copied with all the information").
//
// The FAMILY is always the customer (orders.customer_email), so every later lookup, follow-up
// and sign-in stays theirs. The scholarship PROGRAM is copied (cc) on the emails about the order.
//
// Where it lives: the Checkout Session's metadata (esa_cart + copy_email), which the webhook
// already stores whole in orders.raw. No column, no migration.
//
// Who may set it: only a checkout that names a known program cart (ESA_CARTS). Any other checkout
// that sends a copy_email is sold exactly as before and the address is ignored.
//
// PINNED (2026-12-16): West Virginia's copy address is fixed here (ESA_CART_COPY_TO), per Hope's own
// email of 12/16 (thread 1a242e9da53c7d85): the program's copy of every order email goes to exactly
// wvorders@studentfirsttech.com. For a pinned cart the body's copy_email is ignored entirely, so
// neither the page nor a stranger can choose where a program's copies go.
//
// NEVER copied: marketing, review requests, cart reminders, texts, Online Year renewal notices, and
// the Online Year sign-in code (the code opens the family's account). Stripe's own receipt goes to one
// address only, so the itemized receipt in OUR email is the program's: the order confirmation (print),
// the delivery email (Starter) and the "ready" email (Online Year, online-year-email-send.ts).

import { alertFounder } from './founder-alert.ts';
import { isE2eMetadata } from './e2e-mode.ts';

/** The program carts that may copy a second address, by the code the page sends. */
export const ESA_CARTS: Readonly<Record<string, string>> = { WV: 'West Virginia Hope Scholarship' };

/**
 * The program's own copy address, by cart code. A pinned cart always copies this address and never
 * reads body.copy_email. web/lib/esaCart.ts shows the same address (ESA_CART_PROGRAM_EMAIL), and
 * src/test/esaCart.test.tsx holds the two equal.
 */
export const ESA_CART_COPY_TO: Readonly<Record<string, string>> = { WV: 'wvorders@studentfirsttech.com' };

export const ESA_CART_KEY = 'esa_cart';
export const COPY_EMAIL_KEY = 'copy_email';
/** The parent's name, typed on the cart: the program's staff may be the one paying by card. */
export const FAMILY_NAME_KEY = 'family_name';

const EMAIL_RE = /^[^\s@<>,;"]{1,64}@[^\s@<>,;"]{1,190}\.[^\s@<>,;"]{2,63}$/;

/** Trimmed, lower-cased, one plain address; null for anything else (a list, a name, a header). */
export function normalizeCopyEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** 2 to 120 characters on one line with at least one letter; null otherwise (online_year_parents holds 120). */
export function cleanFamilyName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const n = v.replace(/\s+/gu, ' ').trim();
  return n.length >= 2 && n.length <= 120 && /\p{L}/u.test(n) && !/[<>]/.test(n) ? n : null;
}

export type EsaCartParse =
  | { kind: 'none' }
  | { kind: 'ok'; metadata: Record<string, string> }
  | { kind: 'refuse'; code: string; message: string };

/**
 * What the checkout body says about a program cart. A body with no esa_cart is every ordinary
 * checkout and changes nothing. A program cart must carry two good, different addresses: refusing
 * here is free, while a missing copy after the sale is a receipt the program never got. A pinned
 * cart (ESA_CART_COPY_TO) takes its copy address from there and ignores body.copy_email.
 */
export function parseEsaCart(body: Record<string, unknown> | null | undefined): EsaCartParse {
  const code = body?.esa_cart;
  if (code === undefined || code === null || code === '') return { kind: 'none' };
  if (typeof code !== 'string' || !Object.prototype.hasOwnProperty.call(ESA_CARTS, code)) {
    return { kind: 'refuse', code: 'ESA_CART_UNKNOWN', message: 'We could not start this order. Please reload the page and try again.' };
  }
  const family = normalizeCopyEmail(body?.email);
  if (!family) return { kind: 'refuse', code: 'ESA_FAMILY_EMAIL', message: "Please check the family's email address." };
  const pinned = Object.prototype.hasOwnProperty.call(ESA_CART_COPY_TO, code) ? normalizeCopyEmail(ESA_CART_COPY_TO[code]) : null;
  const copy = pinned ?? normalizeCopyEmail(body?.copy_email);
  if (!copy) return { kind: 'refuse', code: 'ESA_PROGRAM_EMAIL', message: "Please check the scholarship program's email address." };
  if (copy === family) {
    return pinned
      ? { kind: 'refuse', code: 'ESA_SAME_EMAIL', message: "That is the scholarship program's order address. Please enter the family's own email address." }
      : { kind: 'refuse', code: 'ESA_SAME_EMAIL', message: "The two email addresses are the same. Please enter the family's address and the program's address." };
  }
  const name = cleanFamilyName(body?.family_name);
  if (!name) return { kind: 'refuse', code: 'ESA_FAMILY_NAME', message: "Please add the parent's first and last name." };
  return { kind: 'ok', metadata: { [ESA_CART_KEY]: code, [COPY_EMAIL_KEY]: copy, [FAMILY_NAME_KEY]: name } };
}

/** The metadata of an already-checked program cart; {} for every other body. */
export function esaCartMetadata(body: Record<string, unknown> | null | undefined): Record<string, string> {
  const p = parseEsaCart(body);
  return p.kind === 'ok' ? p.metadata : {};
}

const ESA_CART_PAGE: Readonly<Record<string, string>> = { WV: 'https://edeninstitute.health/esa/west-virginia-cart' };

/**
 * Where Stripe sends a program-cart buyer back to: our own cart page, which then shows what is left to
 * pay. Built here, never taken from the request. Null for every ordinary checkout.
 */
export function esaCartReturnUrls(body: Record<string, unknown> | null | undefined): { success: string; cancel: string } | null {
  const p = parseEsaCart(body);
  if (p.kind !== 'ok') return null;
  const page = ESA_CART_PAGE[p.metadata[ESA_CART_KEY]];
  const key = typeof body?.esa_payment === 'string' && /^[a-z_]{1,40}$/.test(body.esa_payment) ? body.esa_payment : '';
  return { success: `${page}?paid=${key}&session_id={CHECKOUT_SESSION_ID}`, cancel: `${page}?cancelled=${key}` };
}

/**
 * A TEST order's program copy (2026-12-17, L2). A pinned cart copies the program's real order desk
 * (wvorders@studentfirsttech.com), and the test checkout (create-checkout-e2e) stamps e2e_test but
 * does not touch the copy, so a test purchase would have emailed Hope a fake order. On an order
 * stamped e2e_test the copy goes here instead: our own inbox, plus-tagged so it is not the buyer's
 * address (E2E buys as hello@, and a copy equal to the customer is dropped below). Keyed on the
 * ORDER's metadata, not E2E_MODE, because the later emails (shipped, delivered, Online Year ready,
 * Starter download) are sent by the live functions, where E2E_MODE is false.
 */
export const E2E_PROGRAM_COPY_TO = 'hello+program-copy@edeninstitute.health';

/** The address to copy on this order's emails, or null. Reads orders.raw (the stored session). */
// deno-lint-ignore no-explicit-any
export function copyEmailFor(order: { raw?: any; customer_email?: string | null } | null | undefined): string | null {
  const m = order?.raw?.metadata;
  if (!isProgramCart(m)) return null;
  const copy = isE2eMetadata(m) ? E2E_PROGRAM_COPY_TO : normalizeCopyEmail(m[COPY_EMAIL_KEY]);
  return copy && copy !== (order?.customer_email ?? '').trim().toLowerCase() ? copy : null;
}

/** True for an order or session from a program cart. Scholarship-paid, so it earns no Starter credit (Laws L-29). */
// deno-lint-ignore no-explicit-any
export function isProgramCart(metadata: any): boolean {
  return typeof metadata?.[ESA_CART_KEY] === 'string' && Object.prototype.hasOwnProperty.call(ESA_CARTS, metadata[ESA_CART_KEY]);
}

/** The program did not get its copy: Camila is told, because nothing else would show it. Never throws. */
export async function alertCopyMissed(label: string, why: string): Promise<void> {
  await alertFounder(
    'A scholarship program did not get its copy of an order email',
    [
      `The family's email went out, but the program's copy did not (${label}).`,
      `Why: ${why}`,
      '',
      "What to do: forward the family's email to the program, or tell Claude (Lane 2).",
    ].join('\n'),
    'order-copy',
  );
}

/**
 * On a program cart the card may belong to the program's staff, and Stripe's billing name becomes the
 * greeting, the receipt's "bill to" and the Online Year's "Licensed to [parent's name]" on every page a
 * child prints. So the webhook puts the parent's name from the cart in its place, once, before anything
 * reads the session. Changes `session` in place (our copy; Stripe keeps its own) and reports if it did.
 */
// deno-lint-ignore no-explicit-any
export function applyFamilyName(session: any): boolean {
  const m = session?.metadata;
  if (!isProgramCart(m)) return false;
  const name = cleanFamilyName(m[FAMILY_NAME_KEY]);
  if (!name) return false;
  session.customer_details = { ...(session.customer_details ?? {}), name };
  return true;
}

/**
 * Send with the copy, and never let the copy cost the family their email: if Resend refuses the
 * message as invalid (400 or 422) while a copy is on it, it is sent once more to the family alone.
 * `post` gets null the second time; a sender with an Idempotency-Key must change the key then,
 * because Resend refuses one key used with two different bodies.
 */
export async function sendWithCopy(
  copy: string | null,
  post: (copy: string | null) => Promise<Response>,
  label: string,
): Promise<Response> {
  const res = await post(copy);
  if (!copy || (res.status !== 400 && res.status !== 422)) return res;
  const detail = (await res.text().catch(() => '')).slice(0, 200);
  console.error(`${label}: Resend refused the message with the program copied (${res.status} ${detail}); sending to the family only`);
  const alone = await post(null);
  if (alone.ok) await alertCopyMissed(label, `Resend refused the program's address, ${copy}`);
  return alone;
}
