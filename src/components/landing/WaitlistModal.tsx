import { newId } from "@/lib/randomId";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { metaTrack } from "@/lib/metaPixel";
import { pinSetHashedEmail, pinTrack } from "@/lib/pinterestTag";
import { getMarketingConsent } from "@/lib/consent";
import { trackEmailSubmit, trackInternalLinkClick } from "@/lib/emailSubmit";
import { checkEmail } from "@/lib/emailTypos";
import { getSignupAttribution } from "@/lib/attribution";
import { FORM_ERROR_FALLBACK, visitorFacingError } from "@/lib/edgeFunctionError";
// The consent wording lives in ONE file shared with the edge function, so the words
// beside the box are exactly the words stored as the consent record.
import { bandFromSource, smsConsentText } from "../../../supabase/functions/_shared/band-waitlist";
import { HEARD_ABOUT_OPTIONS, HEARD_ABOUT_QUESTION } from "../../../supabase/functions/_shared/heard-about";

interface WaitlistModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  audienceId: string;
  title: string;
  subtitle?: string;
  /**
   * Intent tag forwarded to the resend-waitlist EF as the `source` field.
   * Used for segmentation within a single Resend audience.
   * Examples: "reserve" | "sprouts_magnet" | "seedlings_magnet" | "waitlist".
   * Defaults to "waitlist" for backward compatibility with existing callers.
   */
  source?: string;
  /**
   * Optional next step shown on the SUCCESS screen, after the email is captured.
   *
   * Why this exists: the moment someone has just handed over their email is the
   * highest-intent moment in the funnel, and the success screen was a dead end
   * ("You're on the list. We'll be in touch."). This turns it into a doorway.
   *
   * Optional on purpose. This modal is shared by the quiz, community, courses and
   * partner funnels; when these are undefined the success screen renders exactly
   * as before, so no other surface changes.
   */
  successCtaHref?: string;
  successCtaLabel?: string;
  /**
   * GA4 form_name for email_submit (2026-10-28): which FORM this is, one value per
   * placement, e.g. "freebies_sprouts_week1". `source` names the LIST and drives
   * the nurture routing, and the same list is offered from several pages, so it
   * cannot tell the forms apart. Defaults to source.
   */
  formName?: string;
  /** One or two sentences above the button, giving a reason to click. */
  successCtaBlurb?: string;
  /**
   * Optional wording overrides, added 2026-10-14 for the free-week pop-up
   * (web/lib/freeWeekModal.ts). Undefined keeps the original wording, so every
   * other surface renders exactly as before.
   *   submitLabel      replaces "Connect With Us" on the button.
   *   successMessage   replaces "You're on the list. We'll be in touch."
   *   successSubtitle  replaces the subtitle once the address is in; "" hides it.
   */
  submitLabel?: string;
  successMessage?: string;
  successSubtitle?: string;
  /**
   * Late-email fallback, added 2026-11-12 for the free-week pop-up (Lane 2 area 5
   * F3, founder-approved wording in web/lib/freeWeekModal.ts). resend-waitlist
   * answers welcome_email_sent=false when Resend did not accept the welcome email;
   * the success screen used to say "on its way" regardless. When all three are set
   * and that happens, lateMessage replaces the success line and a button links to
   * lateHref. Undefined (every other surface) keeps the normal success screen.
   */
  lateMessage?: string;
  lateHref?: string;
  lateLabel?: string;
  /**
   * Explicit entry_funnel override, forwarded to the resend-waitlist EF.
   * Takes precedence over the legacy audienceId→funnel mapping there, so a
   * surface that shares an audienceId with another funnel (e.g. Community and
   * Eden's Table both use 'a48cb66e-…') can label its leads correctly.
   * Omit to let the EF resolve the funnel from audienceId/source.
   */
  funnel?: string;
  /**
   * Optional segmentation context (surface, Pattern, etc.) forwarded to the EF
   * as `metadata`. Persisted on waitlist_signups.metadata for later analysis.
   */
  metadata?: Record<string, unknown>;
}

const WaitlistModal = ({ open, onOpenChange, audienceId, title, subtitle, source = "waitlist", funnel, metadata, successCtaHref, successCtaLabel, successCtaBlurb, submitLabel, successMessage, successSubtitle, formName, lateMessage, lateHref, lateLabel }: WaitlistModalProps) => {
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  // Tracks that we've already surfaced a *soft* (fuzzy) typo suggestion for the
  // current address, so a deliberate re-submit is allowed through. Re-armed
  // whenever the email field changes.
  const [typoAcknowledged, setTypoAcknowledged] = useState(false);
  // Cultivators / Practitioners waitlists only (2026-09-24): optional mobile number
  // and an UNTICKED launch-alert consent box. Every other use of this modal is unchanged.
  const phoneBand = bandFromSource(source);
  const [phone, setPhone] = useState("");
  // "How did you hear about us?" (2026-11-24, Camila's taps): optional, free-week sign-ups only (_shared/heard-about.ts).
  const isFreeWeek = source === "sprouts_magnet" || source === "seedlings_magnet";
  const [heardAbout, setHeardAbout] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  // True when the sign-up went through but the server says the welcome email did
  // not (welcome_email_sent === false) and this surface has a late fallback.
  const [late, setLate] = useState(false);
  const [error, setError] = useState("");

  const acceptSuggestion = () => {
    if (emailSuggestion) {
      setEmail(emailSuggestion);
      setEmailSuggestion(null);
      setTypoAcknowledged(false);
      setError("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Guard against misspelled email domains before we create a Resend contact
    // that can only ever hard-bounce.
    const check = checkEmail(email);
    // 1. Dead/undeliverable domain (gmail.con, gmail.co) or a structurally
    //    broken address (gmail with no dot, a local part ending in a dot).
    //    Always block. Do NOT require a suggestion: the structural cases often
    //    have no confident correction, and requiring one used to let them
    //    through to a send that could only fail.
    if (check.invalid) {
      if (check.suggestion) setEmailSuggestion(check.suggestion);
      setError("That email address looks misspelled. Please check it.");
      return;
    }
    // 2. Fuzzy match (yaboo.com → yahoo.com): block the FIRST submit so the
    //    suggestion is seen, but let a deliberate second submit through in case
    //    the address is an unusual-but-valid domain.
    if (check.suggestion && !typoAcknowledged) {
      setEmailSuggestion(check.suggestion);
      setTypoAcknowledged(true);
      setError("Double-check your email. Tap the suggestion if it's a typo, or submit again to keep what you entered.");
      return;
    }

    setLoading(true);

    try {
      const fbEventId = newId();
      // Where this person actually came from. The EF has always stored these;
      // until 2026-08-28 the form never sent them, so 0 of 1,731 signups had a
      // utm_source. See src/lib/attribution.ts. Since 2026-11-30 it also carries the last marked
      // touch as `last`, kept on the signup_events row (audit sec 5 fix 2).
      const attribution = getSignupAttribution();
      const marketingConsent = getMarketingConsent() === "granted";
      const { data, error: fnError } = await supabase.functions.invoke("resend-waitlist", {
        body: {
          firstName,
          email,
          audienceId,
          source,
          fbEventId,
          marketingConsent,
          ...(phoneBand ? { phone, smsConsent } : {}),
          ...(isFreeWeek && heardAbout ? { heard_about: heardAbout } : {}),
          ...attribution,
          ...(funnel ? { entry_funnel: funnel } : {}),
          ...(metadata ? { metadata } : {}),
        },
      });

      if (fnError) throw fnError;
      if (data?.error) throw new Error(data.error);

      trackEmailSubmit(formName || source);
      metaTrack("Lead", { content_name: source, content_category: "waitlist" }, fbEventId);
      // Pinterest lead, only after the signup is confirmed above. `email` is this
      // submit's value, captured before the field is cleared below. The helper
      // hashes it in the browser and attaches it only with marketing consent.
      void pinSetHashedEmail(email).then(() => pinTrack("lead", { lead_type: source, event_id: fbEventId }));
      setLate(data?.welcome_email_sent === false && Boolean(lateMessage && lateHref && lateLabel));
      setSuccess(true);
      setFirstName("");
      setEmail("");
      setHeardAbout("");
      setPhone("");
      setSmsConsent(false);
      setEmailSuggestion(null);
      setTypoAcknowledged(false);
    } catch (err: unknown) {
      setError(await visitorFacingError(err, FORM_ERROR_FALLBACK));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = (val: boolean) => {
    if (!val) {
      setSuccess(false);
      setLate(false);
      setError("");
      setEmailSuggestion(null);
      setTypoAcknowledged(false);
    }
    onOpenChange(val);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-card border-border max-w-md">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl text-foreground">{title}</DialogTitle>
          {(() => {
            const shown = success && successSubtitle !== undefined ? successSubtitle : subtitle;
            return shown ? (<p className="font-body text-sm text-muted-foreground mt-2">{shown}</p>) : null;
          })()}
        </DialogHeader>
        {success ? (
          <div className="py-8 text-center">
            <p className="font-accent text-lg text-foreground italic mb-2">{late ? lateMessage : successMessage ?? "You're on the list. We'll be in touch."}</p>
            {late && lateHref && lateLabel && (
              <div className="my-3">
                <a
                  href={lateHref}
                  data-cta="post-signup-late-week1"
                  onClick={() => trackInternalLinkClick("post_signup_late_week1", lateHref)}
                  className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 rounded-sm font-body text-sm tracking-wide transition-colors duration-200"
                  style={{ backgroundColor: "#2E3D32", color: "#FAF8F3" }}
                >
                  {lateLabel}
                </a>
              </div>
            )}
            <p className="font-body text-xs text-muted-foreground/70 italic">Using Gmail? Your first email may arrive in your Promotions or Spam folder. Please move it to your Primary inbox so you don't miss anything from us.</p>
            {successCtaHref && successCtaLabel && (
              <div className="mt-6 pt-6 border-t border-border">
                {successCtaBlurb && (
                  <p className="font-body text-sm text-muted-foreground mb-4 leading-relaxed">{successCtaBlurb}</p>
                )}
                {/* A plain internal link, never UTM-tagged (2026-10-28): the click is
                    a select_content event, and data-cta feeds the first-party beacon. */}
                <a
                  href={successCtaHref}
                  data-cta="post-signup-modal"
                  onClick={() => trackInternalLinkClick("post_signup_modal", successCtaHref)}
                  className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 rounded-sm font-body text-sm tracking-wide transition-colors duration-200"
                  style={{ backgroundColor: "#2E3D32", color: "#FAF8F3" }}
                >
                  {successCtaLabel}
                </a>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5 pt-2">
            <div><label className="block font-accent text-xs tracking-[0.2em] uppercase text-muted-foreground mb-2">First Name</label><input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Your first name" required className="w-full px-4 py-3 bg-background border border-border font-body text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-eden-gold transition-colors" /></div>
            <div>
              <label className="block font-accent text-xs tracking-[0.2em] uppercase text-muted-foreground mb-2">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setEmailSuggestion(null); setTypoAcknowledged(false); }}
                onBlur={() => setEmailSuggestion(checkEmail(email).suggestion)}
                placeholder="your@email.com"
                required
                className="w-full px-4 py-3 bg-background border border-border font-body text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-eden-gold transition-colors"
              />
              {emailSuggestion && (
                <p className="font-body text-sm text-eden-gold mt-2">
                  Did you mean{" "}
                  <button type="button" onClick={acceptSuggestion} className="underline font-semibold">
                    {emailSuggestion}
                  </button>
                  ?
                </p>
              )}
            </div>
            {isFreeWeek && (
              <div>
                <label htmlFor="heard-about" className="block font-accent text-xs tracking-[0.2em] uppercase text-muted-foreground mb-2">{HEARD_ABOUT_QUESTION} (optional)</label>
                <select
                  id="heard-about"
                  value={heardAbout}
                  onChange={(e) => setHeardAbout(e.target.value)}
                  className="w-full px-4 py-3 bg-background border border-border font-body text-foreground focus:outline-none focus:border-eden-gold transition-colors"
                >
                  <option value=""></option>
                  {HEARD_ABOUT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
            )}
            {phoneBand && (
              <div>
                <label className="block font-accent text-xs tracking-[0.2em] uppercase text-muted-foreground mb-2">Mobile number (optional)</label>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(555) 555-5555"
                  className="w-full px-4 py-3 bg-background border border-border font-body text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-eden-gold transition-colors"
                />
                <label className="flex items-start gap-3 mt-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smsConsent}
                    onChange={(e) => setSmsConsent(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0"
                  />
                  <span className="font-body text-xs text-muted-foreground leading-relaxed">
                    {smsConsentText(phoneBand).split("See our Terms and Privacy Policy.")[0]}
                    See our <a href="/terms" target="_blank" rel="noopener" className="underline">Terms</a> and <a href="/privacy" target="_blank" rel="noopener" className="underline">Privacy Policy</a>.
                  </span>
                </label>
              </div>
            )}
            {error && (<p className="font-body text-sm text-destructive">{error}</p>)}
            <Button variant="eden" size="xl" className="w-full" disabled={loading}>{loading ? "Submitting…" : (submitLabel ?? "Connect With Us")}</Button>
            <p className="text-center font-body text-xs text-muted-foreground/60">No spam. Unsubscribe anytime.</p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default WaitlistModal;
