import { useParams, Link, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
// The store's email + one-reminder box (2026-12-06: the email is asked for before Stripe).
import CheckoutContact, {
  EMPTY_CHECKOUT_CONTACT,
  checkoutContactBody,
  contactEmailMissing,
  type CheckoutContactValue,
} from "../../web/components/islands/CheckoutContact";
import { useEdenPattern } from "@/hooks/useEdenPattern";
import { useCurrentTier } from "@/hooks/useCurrentTier";
import { isSubscriberTier } from "@/hooks/useHerbsDirectory";
import { patternNameToSlug } from "@/lib/amazonKitUrls";
import { APOTHECARY_PRICES } from "@/lib/apothecaryPrices";
import { HERB_CATALOG_SIZE } from "@/lib/herbCatalog";
import { constitutionProfiles } from "@/lib/constitution-data";
import { getTypeFromSlug } from "@/lib/constitution-utils";
import { ROUTES } from "@/lib/routes";
import { trackCta } from "@/lib/trackCta";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { useStructuredData } from "@/lib/useStructuredData";
import Navbar from "@/components/landing/Navbar";

import { getFbAttribution } from "@/lib/fbAttribution";
import { getCheckoutAttribution } from "@/lib/attribution";

const Results = () => {
  const { constitutionSlug } = useParams<{ constitutionSlug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: tier, isLoading: tierLoading } = useCurrentTier();
  const isSubscriber = isSubscriberTier(tier);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [error, setError] = useState("");
  const [contact, setContact] = useState<CheckoutContactValue>(EMPTY_CHECKOUT_CONTACT);
  const [emailMissing, setEmailMissing] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  // A signed-in reader's email is filled in for her (she can change it).
  useEffect(() => {
    if (user?.email) setContact((c) => (c.email ? c : { ...c, email: user.email ?? "" }));
  }, [user?.email]);

  // PR η fix #7 — Pattern Detail page active-profile awareness.
  //
  // The /results/:slug route is intentionally URL-slug-driven for SEO
  // (one canonical URL per Pattern, indexable individually). Camila
  // reproduced the bug on production: she switched the picker to her
  // person-profile "Olivia" (Pattern: Frozen Knot), navigated to her
  // own /results/pressure-cooker page, and the page kept showing
  // Pressure Cooker — the previous active profile's Pattern — instead
  // of redirecting to Olivia's Frozen Knot page.
  //
  // Approach: rather than abandoning the slug-driven canonical URL
  // (which would hurt SEO), the page redirects when the signed-in
  // user has an active profile whose Pattern slug differs from the URL
  // slug. Anonymous visitors arriving from email links, SERP results,
  // or social shares are NOT redirected — they see whichever Pattern
  // they linked to. The redirect only fires for signed-in users with
  // an actively-resolved Pattern (i.e. a real active-profile context
  // exists), so the SEO/share semantics stay intact.
  //
  // Race-safe: useEdenPattern is gated on the ActiveProfileContext's
  // hydration (per PR δ), so we don't redirect before the context has
  // had a chance to resolve the active profile's Pattern.
  const { data: activePattern, activeProfile, isLoading: patternLoading } =
    useEdenPattern();
  useEffect(() => {
    if (!user) return; // anon visitor — never redirect
    if (patternLoading) return; // wait for context to hydrate
    if (!activePattern) return; // active profile has no Pattern yet
    if (!activeProfile) return; // no picker context, leave URL alone
    if (!constitutionSlug) return; // /results/* with no slug — let the not-found render
    const desiredSlug = patternNameToSlug(activePattern);
    if (desiredSlug && desiredSlug !== constitutionSlug) {
      navigate(`/results/${desiredSlug}`, { replace: true });
    }
  }, [user, patternLoading, activePattern, activeProfile, constitutionSlug, navigate]);

  const constitutionType = constitutionSlug ? getTypeFromSlug(constitutionSlug) : undefined;
  const profile = constitutionType ? constitutionProfiles[constitutionType] : undefined;

  const canonical = constitutionSlug
    ? `https://edeninstitute.health/results/${constitutionSlug}`
    : "https://edeninstitute.health/assessment";

  // Wording matches web/pages/results/[slug].astro (middot, not an em dash).
  const title = profile
    ? `Your Body Pattern: ${profile.nickname} · The Eden Institute`
    : "Body Pattern Not Found · The Eden Institute";
  const description = profile && constitutionType
    ? `Your body pattern is ${profile.nickname} (${constitutionType}). ${profile.tagline} See the herbs that meet this pattern and how to begin.`
    : "We couldn't find that body pattern. Take the Pattern of Eden quiz to find yours.";

  useDocumentMeta({
    title,
    description,
    canonical,
    ogType: "article",
    // The eight real Patterns are static Astro pages; anything else lands here
    // as a 200 "not found" shell, which must not be indexed as a page.
    robots: profile ? undefined : "noindex, follow",
  });

  useStructuredData(
    "article",
    profile && constitutionType
      ? {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: title,
          description,
          url: canonical,
          mainEntityOfPage: canonical,
          datePublished: "2026-04-30",
          dateModified: "2026-04-30",
          author: {
            "@type": "Organization",
            name: "The Eden Institute",
            url: "https://edeninstitute.health",
          },
          publisher: {
            "@type": "Organization",
            name: "The Eden Institute",
            url: "https://edeninstitute.health",
            logo: {
              "@type": "ImageObject",
              url: "https://edeninstitute.health/favicon-512.png",
            },
          },
          about: {
            "@type": "Thing",
            name: profile.nickname,
            alternateName: constitutionType,
          },
          articleSection: "Pattern of Eden · Constitutional Patterns",
          inLanguage: "en-US",
        }
      : null,
  );

  useStructuredData(
    "breadcrumbs",
    profile
      ? {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Home",
              item: "https://edeninstitute.health/",
            },
            {
              "@type": "ListItem",
              position: 2,
              name: "Pattern of Eden Quiz",
              item: "https://edeninstitute.health/assessment",
            },
            {
              "@type": "ListItem",
              position: 3,
              name: profile.nickname,
            },
          ],
        }
      : null,
  );

  if (!profile || !constitutionType) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: "#F5F0E8" }}>
        <Navbar />
        <div className="max-w-xl mx-auto px-6 py-16 text-center">
          <h1 className="font-serif text-3xl font-bold mb-4" style={{ color: "#1C3A2E" }}>
            Body Pattern Not Found
          </h1>
          <p className="font-body text-lg mb-8" style={{ color: "#1C3A2E" }}>
            We couldn't find that body pattern. Take the Pattern of Eden quiz to find yours.
          </p>
          <Button variant="eden" size="xl" className="whitespace-normal h-auto py-3" asChild>
            <Link to={ROUTES.ASSESSMENT}>Take the Pattern of Eden Quiz</Link>
          </Button>
        </div>
      </div>
    );
  }

  // PR η fix #4: short Pattern label without leading "The".
  const patternShort = profile.nickname.replace(/^The\s+/i, "");

  // The /results redirect (above) points a signed-in user at their ACTIVE
  // profile's Pattern slug, which may be a patient or family member rather
  // than the user. Only label the header with that profile's name once the
  // displayed slug actually matches their resolved Pattern, so a practitioner
  // viewing a patient's Pattern never sees it framed as "Your".
  const activeProfileName =
    activeProfile &&
    !activeProfile.is_self &&
    activePattern &&
    patternNameToSlug(activePattern) === constitutionSlug
      ? activeProfile.name
      : null;

  // Suppress the Seed upsell until the tier query resolves so it never
  // flashes at a signed-in practitioner (the top tier sees no upsells).
  // Anon visitors have no tier query blocking them and still see it at once.
  const showSeedUpsell = !isSubscriber && (!user || !tierLoading);

  return (
    <div className="min-h-screen" style={{ backgroundColor: "#F5F0E8" }}>
      <Navbar />

      <div className="max-w-3xl mx-auto px-6 py-16">
        {/* CRO Phase 1 reorder (approved plan §4): reveal → matched herbs →
            Seed (primary) → save-account (soft) → "Also available" row.
            The signup nudge that used to sit ABOVE the reveal moved below
            the Seed block so the emotional payoff comes first. */}

        {/* Type Header */}
        <div className="text-center mb-12">
          <span className="font-accent text-sm tracking-[0.3em] uppercase" style={{ color: "#C9A84C" }}>
            {activeProfileName ? `${activeProfileName}'s Body Pattern` : "Your Body Pattern"}
          </span>
          <h1 className="font-serif text-4xl md:text-5xl font-bold mt-4 mb-2" style={{ color: "#1C3A2E" }}>
            {profile.nickname}
          </h1>
          <p className="font-body text-lg mb-1" style={{ color: "#1C3A2E" }}>
            {constitutionType}
          </p>
          <p className="font-accent text-xl italic" style={{ color: "#C9A84C" }}>
            {profile.tagline}
          </p>
        </div>

        {/* Pattern Summary */}
        <div className="space-y-6 mb-12">
          {profile.description.map((para, i) => (
            <p key={i} className="font-body text-lg leading-relaxed" style={{ color: "#1C3A2E" }}>
              {para}
            </p>
          ))}
        </div>

        {user && (
          <div className="mb-12">
            <Button
              variant="eden"
              size="xl"
              className="w-full"
              onClick={() => navigate(ROUTES.APOTHECARY)}
            >
              Continue to the Apothecary
            </Button>
            <p className="font-body text-xs text-center mt-3" style={{ color: "hsl(30, 10%, 40%, 0.7)" }}>
              Your full directory of {HERB_CATALOG_SIZE} herbs, with match badges based on your Pattern.
            </p>
          </div>
        )}

        <div className="mb-12">
          <h2 className="font-serif text-2xl font-bold mb-6" style={{ color: "#1C3A2E" }}>
            Herbs that meet this pattern
          </h2>
          {/* Each card deep-links into the herb's public monograph
              (/apothecary/:slug, CRO Phase 1). The clinical-why teaser is
              honest: the monograph's clinical study is Seed-gated, so the
              lock line only shows to non-subscribers. */}
          <div className="space-y-4">
            {profile.herbs.slice(0, 3).map((herb) => (
              <Link
                key={herb.herbSlug + herb.name}
                to={ROUTES.APOTHECARY_HERB(herb.herbSlug)}
                data-cta="results-herb-monograph"
                className="block p-5 border border-[hsl(40,20%,80%)] rounded bg-white transition-colors hover:border-[#C9A84C]"
              >
                <h3 className="font-serif text-lg font-bold mb-1" style={{ color: "#C9A84C" }}>
                  {herb.name}
                </h3>
                <p className="font-body text-base mb-3" style={{ color: "#1C3A2E" }}>
                  {herb.note}
                </p>
                <p className="font-body text-sm" style={{ color: "#1C3A2E" }}>
                  <span className="underline underline-offset-4">Read the monograph</span>
                  {" →"}
                </p>
                {showSeedUpsell && (
                  <p className="font-body text-xs mt-1" style={{ color: "hsl(30, 10%, 40%, 0.7)" }}>
                    The full clinical study opens with Seed.
                  </p>
                )}
              </Link>
            ))}
          </div>
        </div>

        {/* Seed subscription — primary conversion CTA. Depth-led (Seed = full
            clinical study) and Pattern-personalized. Shown to non-subscribers;
            forest-filled so it reads as the dominant action above the guide. */}
        {showSeedUpsell && (
          <div className="p-6 md:p-8 border-2 rounded mb-8" style={{ borderColor: "#C9A84C", backgroundColor: "#1C3A2E" }}>
            <p className="font-accent text-xs tracking-[0.3em] uppercase mb-2" style={{ color: "#C9A84C" }}>
              See the clinical why
            </p>
            <h2 className="font-serif text-2xl font-bold mb-3" style={{ color: "#F5F0E8" }}>
              Unlock the full clinical study for your {patternShort}.
            </h2>
            <p className="font-body text-base leading-relaxed mb-6" style={{ color: "rgba(245,240,232,0.85)" }}>
              Seed opens how each of the {HERB_CATALOG_SIZE} herbs acts in the body, which ones suit your {patternShort} pattern and why, and how to prepare and dose them. Actions, tissue states, body systems, and pattern matches.
            </p>
            <Button
              variant="eden"
              size="xl"
              className="w-full whitespace-normal text-sm sm:text-base leading-snug min-h-[48px] h-auto py-3 px-4"
              asChild
              data-cta="results-upgrade-seed"
            >
              <Link to={`${ROUTES.APOTHECARY_PRICING}#tier-seed`}>
                {`Unlock the full study with Seed, ${APOTHECARY_PRICES.seed.monthly}/mo`}
              </Link>
            </Button>
          </div>
        )}

        {/* Progressive account creation — AFTER the result is delivered
            (approved plan §5). Anon gets the soft save card; authed gets
            the quiet confirmation line. */}
        {user ? (
          <div className="text-center mb-12">
            <p className="font-accent text-sm tracking-[0.2em] uppercase mb-1" style={{ color: "#C9A84C" }}>
              {activeProfileName
                ? `${activeProfileName}'s Pattern is saved to your account`
                : "Your Pattern is saved to your account"}
            </p>
          </div>
        ) : (
          <div className="text-center mb-12 p-5 rounded" style={{ backgroundColor: "white", border: "1px solid hsl(40, 20%, 80%)" }}>
            <p className="font-body text-sm mb-3" style={{ color: "#1C3A2E" }}>
              Save this Pattern to a free account so you can come back to it
              any time, and keep a study list of the herbs that fit it.
            </p>
            <Button
              variant="eden"
              size="lg"
              className="w-full whitespace-normal h-auto py-3 leading-snug min-h-[44px]"
              asChild
              data-cta="results-create-account"
            >
              <Link
                to={`${ROUTES.APOTHECARY_SIGNUP}?return_to=${encodeURIComponent(`/results/${constitutionSlug}`)}`}
              >
                Create a free account to save your Pattern
              </Link>
            </Button>
          </div>
        )}

        {/* "Also available" — guide, kit, and (since 2026-10-14) the book, demoted to a compact
            supporting row (approved plan §4/§8: subscription-primary; the
            one-off guide is a stepping stone, not the destination). The
            guide checkout wiring is unchanged, only restyled. */}
        <div className="mb-4 text-center">
          <p className="font-accent text-xs tracking-[0.3em] uppercase" style={{ color: "#C9A84C" }}>
            Also available
          </p>
        </div>
        {error && <p className="font-body text-sm text-destructive mb-4 text-center">{error}</p>}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="flex flex-col p-5 border rounded" style={{ borderColor: "hsl(40, 20%, 80%)", backgroundColor: "white" }}>
            <h3 className="font-serif text-lg font-bold mb-2" style={{ color: "#1C3A2E" }}>
              The Deep-Dive Guide
            </h3>
            <p className="font-body text-sm leading-relaxed mb-4 flex-1" style={{ color: "#1C3A2E" }}>
              All 10 matched herbs with preparation methods, dosages, and
              safety notes, plus lifestyle guidance and a Biblical framework
              for your pattern.
            </p>
            <CheckoutContact
              value={contact}
              onChange={(v) => {
                setContact(v);
                if (emailMissing && !contactEmailMissing(v)) setEmailMissing(false);
              }}
              showError={emailMissing}
              emailRef={emailRef}
              className="mb-4"
            />
            <Button
              variant="eden"
              size="lg"
              className="w-full whitespace-normal leading-snug h-auto py-3"
              data-product="constitution-guide"
              disabled={checkoutLoading}
              onClick={async () => {
                if (contactEmailMissing(contact)) {
                  setEmailMissing(true);
                  emailRef.current?.focus();
                  return;
                }
                setEmailMissing(false);
                setCheckoutLoading(true);
                setError("");
                // Funnel moment (CRO Phase 4): guide checkout-start. This
                // button uses data-product (not data-cta), so the delegated
                // tracker never sees it — no double count.
                trackCta("checkout-start", { lookupKey: "deep_dive_guide" });
                try {
                  const slug = patternNameToSlug(profile.nickname);
                  const { data, error: fnError } = await supabase.functions.invoke("create-checkout", {
                    body: {
          ...getFbAttribution(), attribution: getCheckoutAttribution(),
                      lookup_key: "deep_dive_guide",
                      constitution_type: constitutionType,
                      constitution_nickname: profile.nickname,
                      ...checkoutContactBody(contact),
                      success_url: `https://edeninstitute.health/guide/${slug}?session_id={CHECKOUT_SESSION_ID}`,
                      cancel_url: `https://edeninstitute.health/results/${constitutionSlug}`,
                    },
                  });
                  if (fnError) throw fnError;
                  if (data?.error) throw new Error(typeof data.error === "string" ? data.error : "Checkout failed");
                  if (data?.url) window.location.href = data.url;
                } catch (err: any) {
                  setError(err.message || "Could not start checkout");
                } finally {
                  setCheckoutLoading(false);
                }
              }}
            >
              {checkoutLoading ? "Redirecting…" : "Get the Deep-Dive Guide, $4.99"}
            </Button>
          </div>

          <div className="flex flex-col p-5 border rounded" style={{ borderColor: "hsl(40, 20%, 80%)", backgroundColor: "white" }}>
            <h3 className="font-serif text-lg font-bold mb-2" style={{ color: "#1C3A2E" }}>
              Starter Herb Kit
            </h3>
            <p className="font-body text-sm leading-relaxed mb-4 flex-1" style={{ color: "#1C3A2E" }}>
              A starter set on Amazon, aligned to your pattern, so you can
              begin practicing in your own kitchen.
            </p>
            <a
              href={profile.amazonUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-cta="results-amazon-kit"
              className="inline-flex items-center justify-center w-full px-4 py-3 font-serif font-bold text-sm tracking-wider uppercase transition-colors rounded"
              style={{ backgroundColor: "#1C3A2E", color: "#F5F0E8" }}
            >
              Shop on Amazon
            </a>
            <p className="font-body text-xs text-center mt-2" style={{ color: "hsl(30, 10%, 40%, 0.6)" }}>
              Affiliate link. I earn a small commission at no cost to you.
            </p>
          </div>

          <div className="flex flex-col p-5 border rounded" style={{ borderColor: "hsl(40, 20%, 80%)", backgroundColor: "white" }}>
            {/* 2026-10-14: was the Foundations Course card. The course is retired
                (founder: "I don't want an adult course, just the books"). */}
            <h3 className="font-serif text-lg font-bold mb-2" style={{ color: "#1C3A2E" }}>
              Back to Eden, the Book
            </h3>
            <p className="font-body text-sm leading-relaxed mb-4 flex-1" style={{ color: "#1C3A2E" }}>
              The book this quiz comes from. Chapter 8 teaches the art of
              reading a person's pattern before reaching for any remedy.
            </p>
            <a
              href="/back-to-eden"
              data-cta="results-book"
              className="inline-flex items-center justify-center w-full px-4 py-3 font-serif font-bold text-sm tracking-wider uppercase transition-colors rounded"
              style={{ backgroundColor: "#C9A84C", color: "#1C3A2E" }}
            >
              See the Book
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Results;
