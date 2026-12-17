// Email + one-reminder checkbox shown above a curriculum buy button
// (Spring Buying Season Plan move 1, founder "All 13: Do it" 2026-11-18).
//
// Why: 32 checkouts were started and left between 9/29 and 11/14 and none got
// the abandoned-checkout reminder: 16 never typed an email on Stripe's page, 16
// never gave Stripe's promotional consent (checkout_recoveries). Taking the email
// here hands it to Stripe as customer_email (so Stripe's page arrives filled in)
// and to the webhook in metadata, and the box records a yes to ONE reminder.
//
// Rules this piece keeps:
//   - It never disables the button and carries no `required` attribute: native form
//     validation fires before any JS and its tooltip often does not show, which is
//     how the preorder Reserve button swallowed clicks for days in July. (Until
//     2026-12-06 a blank email was simply not sent; see the required rule below.)
//   - The box starts UNCHECKED, like the site's text-message consent box, EXCEPT for a
//     visitor the server reports in the US (2026-12-16, below).
//   - No em dashes in buyer-facing copy.
//
// 2026-12-06 (lane ROI review, "capture the email before Stripe"): the email is
// now REQUIRED on every cart that shows this box. Real carts since 11/18 mostly
// left the optional field blank (12/4 Seedlings set, 12/3 + 12/5 Back to Eden
// paperback: checkout_recoveries no_email), and Stripe asks for the email anyway,
// so asking here first loses nothing. Still no `required` attribute and no
// disabled button (the July rule above): the buy button runs `contactEmailMissing`
// and, when it is blank or unusable, shows CONTACT_EMAIL_MISSING under the field,
// focuses it, and does not call create-checkout.
//
// 2026-12-16 (founder tap "Yes, pre-tick for US (Recommended)"): the reminder box
// starts TICKED when the visitor's country is the US, and unticked everywhere else
// and whenever the country is unknown. (The 12/16 reason given, "8 real shoppers left
// checkout and 7 got no reminder only because the box was unticked", was corrected 12/17:
// all 8 were no-email Deep-Dive sessions, none after a site visit.) Nothing else
// changes: one reminder, the same words, and Stripe's own opt-out still wins.
// The country comes ONLY from /api/visitor-country (api/visitor-country.ts), which
// answers with Vercel's `x-vercel-ip-country` request header; see
// web/lib/visitorCountry.ts. Never from time zone or language. A failed or slow
// (over VISITOR_COUNTRY_TIMEOUT_MS, 5 s since 12/17) lookup leaves the box unticked, and a box the shopper has touched is
// never changed by the lookup. Every box on the site gets its state from
// useCheckoutContact or useReminderBox below, so the rule lives in one place.

import { useCallback, useEffect, useId, useRef, useState, type Ref, type SetStateAction } from "react";
import { getVisitorCountry, knownVisitorCountry } from "../../lib/visitorCountry";
// A usable email or null. Shared with create-checkout and the print ship-to form, so
// all three refuse exactly the addresses Stripe refuses (a trailing dot or comma,
// "<...>", a zero-width space); one Stripe refused used to fail the whole checkout
// (2026-11-19). Stripe still does the real check.
import { cleanContactEmail } from "../../../supabase/functions/_shared/contact-email";

export { cleanContactEmail };

export interface CheckoutContactValue {
  email: string;
  remind: boolean;
}

/** The one-reminder box's words (approved 2026-11-18). Shared with the Online Year order page. */
export const REMINDER_BOX_LINE = "If I don't finish checking out, send me one reminder.";

export const EMPTY_CHECKOUT_CONTACT: CheckoutContactValue = { email: "", remind: false };

/** Where the reminder box starts: ticked only for a server-reported country of exactly "US". */
export function reminderStartsTicked(country: string | null | undefined): boolean {
  return country === "US";
}

/**
 * Once per mount: if the server says the visitor is in the US and the shopper has not
 * touched the box yet, tick it. Unknown, failed, slow or non-US: nothing happens.
 */
function usePretickForUs(tick: () => void, touched: { current: boolean }) {
  useEffect(() => {
    let live = true;
    void getVisitorCountry().then((country) => {
      if (live && !touched.current && reminderStartsTicked(country)) tick();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * The email + reminder state for a buy box (CheckoutContact or ReminderOnlyBox).
 * Starts with the reminder box unticked (ticked straight away if this page already
 * knows the visitor is in the US), then ticks it for the US once the lookup answers.
 * Any change to `remind` from the setter counts as the shopper's own choice, and the
 * lookup never overrides it.
 */
export function useCheckoutContact(): [CheckoutContactValue, (next: SetStateAction<CheckoutContactValue>) => void] {
  const touched = useRef(false);
  const [value, setValue] = useState<CheckoutContactValue>(() => ({
    ...EMPTY_CHECKOUT_CONTACT,
    remind: reminderStartsTicked(knownVisitorCountry()),
  }));
  usePretickForUs(() => setValue((prev) => (touched.current || prev.remind ? prev : { ...prev, remind: true })), touched);
  const set = useCallback((next: SetStateAction<CheckoutContactValue>) => {
    setValue((prev) => {
      const v = typeof next === "function" ? next(prev) : next;
      if (v.remind !== prev.remind) touched.current = true;
      return v;
    });
  }, []);
  return [value, set];
}

/** The reminder box alone (a page that already has the email): same start rule as useCheckoutContact. */
export function useReminderBox(): [boolean, (next: boolean) => void] {
  const touched = useRef(false);
  const [remind, setRemind] = useState<boolean>(() => reminderStartsTicked(knownVisitorCountry()));
  usePretickForUs(() => setRemind((prev) => (touched.current ? prev : true)), touched);
  const set = useCallback((next: boolean) => {
    touched.current = true;
    setRemind(next);
  }, []);
  return [remind, set];
}

/** The email field's label (2026-12-06, required). */
export const CONTACT_EMAIL_LABEL = "Your email (for your receipt)";
/** Shown under the field when the buy button is pressed with no usable email. */
export const CONTACT_EMAIL_MISSING = "Please add your email. We send your receipt there.";

/** True when the buy button must stop and ask for the email first. */
export function contactEmailMissing(v: CheckoutContactValue): boolean {
  return cleanContactEmail(v.email) === null;
}

/**
 * The fields to add to a create-checkout request body. Nothing when the email is
 * blank or malformed (the reminder needs an address, so the box alone sends
 * nothing either).
 */
export function checkoutContactBody(v: CheckoutContactValue): { email?: string; reminder_consent?: boolean } {
  const email = cleanContactEmail(v.email);
  if (!email) return {};
  return { email, reminder_consent: v.remind === true };
}

export default function CheckoutContact({
  value,
  onChange,
  className = "",
  showError = false,
  emailRef,
  idPrefix,
}: {
  value: CheckoutContactValue;
  onChange: (next: CheckoutContactValue) => void;
  className?: string;
  /** The buy button was pressed with no usable email: say so under the field. */
  showError?: boolean;
  /** So the buy button can move the cursor to the field. */
  emailRef?: Ref<HTMLInputElement>;
  /** Fixed ids (the Back to Eden step renders outside React's tree order). */
  idPrefix?: string;
}) {
  const reactId = useId();
  const id = idPrefix ?? reactId;
  return (
    <div className={`text-left ${className}`}>
      {/* Styled like the print box's optional "Mobile number for text updates" field. */}
      <label htmlFor={`${id}-email`} className="block font-body text-sm text-muted-foreground">
        {CONTACT_EMAIL_LABEL}
      </label>
      <input
        id={`${id}-email`}
        ref={emailRef}
        aria-invalid={showError ? true : undefined}
        aria-describedby={showError ? `${id}-email-error` : undefined}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={value.email}
        onChange={(e) => onChange({ ...value, email: e.target.value })}
        className="mt-1 w-full rounded-md border px-3 py-2 bg-background font-body text-sm"
        style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}
      />
      {showError && (
        <p id={`${id}-email-error`} role="alert" className="mt-1 font-body text-sm" style={{ color: "#9b2c2c" }}>
          {CONTACT_EMAIL_MISSING}
        </p>
      )}
      <p className="mt-1 font-body text-xs text-muted-foreground">
        We fill it in on the checkout page for you, and send your receipt there.
      </p>
      <label className="mt-2 flex items-start gap-2 font-body text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={value.remind}
          onChange={(e) => onChange({ ...value, remind: e.target.checked })}
          className="mt-1"
        />
        <span>{REMINDER_BOX_LINE}</span>
      </label>
    </div>
  );
}

/**
 * The one-reminder box alone, for a cart that already asks for the email in its
 * own form (a heavy print order's ship-to address). Same approved words. Its state
 * comes from useCheckoutContact, so it starts ticked for the US like the full box.
 */
export function ReminderOnlyBox({
  checked,
  onChange,
  className = "",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  className?: string;
}) {
  return (
    <label className={`flex items-start gap-2 text-left font-body text-sm text-muted-foreground ${className}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1" />
      <span>{REMINDER_BOX_LINE}</span>
    </label>
  );
}
