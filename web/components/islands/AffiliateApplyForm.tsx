// AffiliateApplyForm (/affiliates, 2026-12-17). Camila's yes via AFF 16:3x: a "Become an affiliate"
// apply page; the AFF lane vets every application and a code is made only after AFF vets it AND
// Camila says yes. So this form never mints anything: it stores the application and emails hello@.
//
// Backend: the existing submit-partner-inquiry Edge Function, unchanged (no deploy, no migration).
// It writes public.partner_inquiries (source of truth) and emails hello@ best-effort, with its own
// per-IP limit. An application goes in as inquiryType "creator", sourcePage "affiliates" and
// orgName "Affiliate application", so the hello@ subject reads
// "[Partner inquiry] Podcaster / creator — <name> · Affiliate application" and AFF can pull them with
// `source_page = 'affiliates'`. The answers that have no column of their own travel in `message`,
// one labelled line each (buildAffiliateMessage).
//
// client:only — imports the Supabase client (touches localStorage at module load).

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { FORM_ERROR_FALLBACK, visitorFacingError } from "@/lib/edgeFunctionError";

export const AFFILIATE_SOURCE_PAGE = "affiliates";
export const AFFILIATE_ORG_NAME = "Affiliate application";

export interface AffiliateAnswers {
  firstName: string;
  lastName: string;
  email: string;
  mainLink: string;
  otherLinks: string;
  followers: string;
  kids: string;
  howShare: string;
  faith: string;
}

/** Field caps (the function caps message at 5000, name at 200: 99 + space + 99, the rest at 200-500). */
const CAP = { name: 99, link: 500, followers: 200, kids: 300, otherLinks: 1000, long: 1500 } as const;
const cut = (s: string, n: number) => s.trim().slice(0, n);

/** The labelled lines AFF reads in the hello@ email and the partner_inquiries row. */
export function buildAffiliateMessage(a: AffiliateAnswers): string {
  return [
    "AFFILIATE APPLICATION (from /affiliates)",
    `Other links: ${cut(a.otherLinks, CAP.otherLinks) || "(none)"}`,
    `Kids' ages / grades: ${cut(a.kids, CAP.kids)}`,
    `How I would share Eden's Table: ${cut(a.howShare, CAP.long)}`,
    `Faith (optional): ${cut(a.faith, CAP.long) || "(skipped)"}`,
  ].join("\n");
}

/** The body sent to submit-partner-inquiry. */
export function affiliateInquiryBody(a: AffiliateAnswers) {
  return {
    inquiryType: "creator",
    sourcePage: AFFILIATE_SOURCE_PAGE,
    name: `${cut(a.firstName, CAP.name)} ${cut(a.lastName, CAP.name)}`.trim(),
    email: a.email.trim(),
    orgName: AFFILIATE_ORG_NAME,
    website: cut(a.mainLink, CAP.link),
    audienceSize: cut(a.followers, CAP.followers),
    groupSize: null,
    message: buildAffiliateMessage(a),
  };
}

const EMPTY: AffiliateAnswers = {
  firstName: "", lastName: "", email: "", mainLink: "", otherLinks: "", followers: "", kids: "", howShare: "", faith: "",
};

const inputClass =
  "w-full px-4 py-3 bg-background border border-border font-body text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-eden-gold transition-colors";
const labelClass = "block font-accent text-xs tracking-[0.2em] uppercase text-muted-foreground mb-2";

export default function AffiliateApplyForm() {
  const [a, setA] = useState<AffiliateAnswers>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const thanksRef = useRef<HTMLDivElement>(null);
  // The form is swapped for the thank-you, so move focus there (keyboard and screen-reader users).
  useEffect(() => {
    if (done) thanksRef.current?.focus();
  }, [done]);
  const set = (k: keyof AffiliateAnswers) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setA((prev) => ({ ...prev, [k]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("submit-partner-inquiry", {
        body: affiliateInquiryBody(a),
      });
      if (fnError) throw fnError;
      if (data?.error) throw new Error(data.error);
      // No Meta "Lead" here on purpose (#958 review): the ads optimise on Lead, and an affiliate
      // application is not a family lead. The cta beacon on the button still counts the tap.
      setDone(true);
    } catch (err: unknown) {
      setError(await visitorFacingError(err, FORM_ERROR_FALLBACK));
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div ref={thanksRef} tabIndex={-1} className="max-w-md mx-auto text-center py-8 outline-none" role="status">
        <p className="font-serif text-2xl mb-3" style={{ color: "hsl(var(--eden-bark))" }}>Thank you!</p>
        <p className="font-body text-muted-foreground leading-relaxed">
          We have your application. We read every one ourselves and will write back to you by email.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-md mx-auto space-y-5" data-affiliate-form>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="aff-first" className={labelClass}>First name</label>
          <input id="aff-first" type="text" autoComplete="given-name" value={a.firstName} onChange={set("firstName")} required maxLength={CAP.name} className={inputClass} />
        </div>
        <div>
          <label htmlFor="aff-last" className={labelClass}>Last name</label>
          <input id="aff-last" type="text" autoComplete="family-name" value={a.lastName} onChange={set("lastName")} required maxLength={CAP.name} className={inputClass} />
        </div>
      </div>
      <div>
        <label htmlFor="aff-email" className={labelClass}>Email</label>
        <input id="aff-email" type="email" autoComplete="email" value={a.email} onChange={set("email")} required className={inputClass} placeholder="your@email.com" />
      </div>
      <div>
        <label htmlFor="aff-main" className={labelClass}>Your main channel (link)</label>
        <input id="aff-main" type="text" inputMode="url" value={a.mainLink} onChange={set("mainLink")} required maxLength={CAP.link} className={inputClass} placeholder="Instagram, YouTube, blog or podcast link" />
      </div>
      <div>
        <label htmlFor="aff-other" className={labelClass}>Other links (optional)</label>
        <textarea id="aff-other" value={a.otherLinks} onChange={set("otherLinks")} rows={2} maxLength={CAP.otherLinks} className={inputClass} />
      </div>
      <div>
        <label htmlFor="aff-followers" className={labelClass}>About how many followers?</label>
        <input id="aff-followers" type="text" value={a.followers} onChange={set("followers")} required maxLength={CAP.followers} className={inputClass} placeholder="e.g. 8,000 on Instagram" />
      </div>
      <div>
        <label htmlFor="aff-kids" className={labelClass}>Your kids' ages or grades</label>
        <input id="aff-kids" type="text" value={a.kids} onChange={set("kids")} required maxLength={CAP.kids} className={inputClass} placeholder="e.g. 5, 7 and 10" />
      </div>
      <div>
        <label htmlFor="aff-share" className={labelClass}>How would you share Eden's Table?</label>
        <textarea id="aff-share" value={a.howShare} onChange={set("howShare")} required rows={3} maxLength={CAP.long} className={inputClass} placeholder="A sentence or two is plenty." />
      </div>
      <div>
        <label htmlFor="aff-faith" className={labelClass}>Anything about your faith you'd like us to know? (optional)</label>
        <textarea id="aff-faith" value={a.faith} onChange={set("faith")} rows={2} maxLength={CAP.long} className={inputClass} />
      </div>
      {error && <p className="font-body text-sm text-destructive" role="alert">{error}</p>}
      <Button variant="eden" size="xl" className="w-full" disabled={loading} data-cta="affiliates-apply-submit">
        {loading ? "Sending…" : "Send my application"}
      </Button>
    </form>
  );
}
