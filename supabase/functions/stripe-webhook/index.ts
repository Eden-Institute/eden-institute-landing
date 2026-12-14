// supabase/functions/stripe-webhook/index.ts
// Eden Apothecary — Stripe webhook handler
// Listens for subscription lifecycle events AND one-time payment completion,
// reconciling the `profiles` table for subscriptions, the `quiz_completions`
// table for guide/course one-off purchases, AND the orders table for the
// founding-preorder system (state machine + confirmation messaging).
//
// Auth model: webhooks are NOT user-authenticated. Stripe signs every request with
// an HMAC-SHA256 signature using the STRIPE_WEBHOOK_SECRET. We verify that
// signature before trusting any payload. No JWT.
//
// IMPORTANT: Deploy with "Verify JWT with legacy secret" OFF — Stripe does not
// send a Supabase JWT. If the toggle is ON, every webhook request will 401.
//
// Events handled:
//   customer.subscription.created  → initial profile write (tier, status, period)
//   customer.subscription.updated  → plan change, cancellation scheduled, status change
//   customer.subscription.deleted  → subscription ended → downgrade to 'free'
//   checkout.session.completed     → one-time payment completion (mode='payment')
//                                     → dispatch by metadata / lookup_key:
//                                       preorder_sku → preorder order + preorder_hold + messages
//                                       print_sku    → retail order + ready_to_fulfill + Lulu job queued
//                                       deep_dive_guide → quiz_completions.purchased_guide
//                                       course_*        → quiz_completions.purchased_course
//                                       (Founders Edition rails for sprouts_complete,
//                                       seedlings_complete, two_band_bundle and nb_addon
//                                       removed 2026-09-15; recoverable from git history.
//                                       create-checkout refuses those keys.)
//                                       online_year_cart → orders + online_year_licenses via
//                                       online_year_grant_purchase (OY3, 2026-11-25; dark)
//   charge.dispute.created         → an Online Year order's licenses close (OY3). The live
//                                     endpoint must subscribe to this event for it to arrive.
//   checkout.session.expired       → abandoned-checkout reminder email (2026-09-28;
//                                     consent-gated, one per address per 30 days;
//                                     see _shared/checkout-recovery.ts)
//   charge.refunded                → preorder order → refunded (suppresses messaging)
//   GA4 (2026-10-28)               → every paid checkout, every subscription invoice
//                                     and every refund goes to Google Analytics through
//                                     the Measurement Protocol, with the outcome written
//                                     to payments.ga4_status (_shared/ga4-mp.ts)
//   charge.succeeded               → LearnWorlds course purchase → course_sales
//                                     (Foundations Course sells on LearnWorlds through THIS
//                                     Stripe account via Stripe Connect; those charges carry
//                                     `application` and never come from our Checkout Sessions.
//                                     LearnWorlds webhooks are a paid-plan feature, so this is
//                                     the only sale signal we get. Added 2026-09-10.
//                                     Since 2026-09-15 only Connect-application charges
//                                     count; description-only matches email the founder
//                                     for review. See _shared/learnworlds-charge.ts.)
//
// Errors are captured to Sentry (SENTRY_DSN secret; graceful no-op without it).

import { serve } from "https://deno.land/std@0.224.0/http/server.ts"
import Stripe from "https://esm.sh/stripe@14.21.0?target=denonext"
import { WIRED_CART_KEY, wiredOrderLabel } from "../_shared/wired-checkout.ts"
import { heardAboutFromSession } from "../_shared/heard-about.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { claimStripeEvent, markEventProcessed, markEventError, getOrderByPaymentIntent } from "../_shared/order-db.ts"
import { sendPartialRefundEmail } from "../_shared/order-messages.ts"
import { setContactProperties } from "../_shared/resend-contacts.ts"
import { recordPreorderFromSession, recordRetailOrderFromSession, applyRefundByPaymentIntent, ResolvedLineItem } from "../_shared/order-flow.ts"
import { applyFamilyName, isProgramCart } from "../_shared/order-copy.ts"
import { mergePrintLines, PrintProductKeys } from "../_shared/print-lines.ts"
import { likelyNeedsGround } from "../_shared/print-pricing.ts"
import { isGroundUndeliverable, shippingDetailsFromMetadata } from "../_shared/ship-address.ts"
import { cancelLuluForRefund, enqueueLuluJob, notifyFounder } from "../_shared/lulu-fulfillment.ts"
import { notifyFoundingMilestones } from "../_shared/founding-milestones.ts"
import { productForPriceId } from "../_shared/order-config.ts"
import { captureException } from "../_shared/sentry.ts"
import { sendMetaCapiPurchase } from "../_shared/meta-capi.ts"
import { getGuideByNickname, getGuideBySlug } from "../_shared/guide/registry.ts"
import { STARTER_BANDS, StarterBand, starterBandForLookupKey, starterBandHasCredit } from "../_shared/starter-config.ts"
import { starterOrderLabel } from "../_shared/receipt.ts"
// Back to Eden PDFs, 2026-09-25.
import { BOOK_RECEIPT_NAMES, bookDigitalReceipt } from "../_shared/receipt.ts"
import { bookDigitalBySku, newDownloadToken, sendBookDeliveryEmail } from "../_shared/book-shop.ts"
import { deliveryIdempotencyKey } from "../_shared/resend-idempotency.ts"
import { isMetaReportablePurchase, unsentOrderEmails } from "../_shared/webhook-guards.ts"
import {
  creditIssuanceOpen,
  deactivateCreditForRefundedStarter,
  issueStarterCreditForBand,
  recordStarterCreditRedemptions,
} from "../_shared/starter-credit.ts"
import { escapeLikePattern } from "../_shared/like-escape.ts"
import { classifyLearnWorldsCharge } from "../_shared/learnworlds-charge.ts"
import { thisRefundCents } from "../_shared/refund-amount.ts"
import { E2E_MODE, isE2eMetadata, stripeSecretKey, stripeWebhookSecret } from "../_shared/e2e-mode.ts"
import { attributionColumnsFromMetadata, lastTouchColumnsFromMetadata } from "../_shared/purchase-attribution.ts"
// Every sale, renewal and refund reported to GA4 from here, 2026-10-28.
import {
  buildPurchase,
  buildRefund,
  centsToValue,
  checkoutRef,
  decideGa4,
  fallbackClientId,
  ga4VisitorFromMetadata,
  sendGa4,
  type Ga4Item,
  type Ga4Status,
} from "../_shared/ga4-mp.ts"
// Abandoned-checkout recovery email, 2026-09-28.
import {
  CART_RECOVERY_COOLDOWN_DAYS,
  CART_RECOVERY_SENDING,
  RecoveryFacts,
  buildCartRecoveryEmail,
  decideCartRecovery,
  precheckExpiredSession,
  recoveryItemNames,
} from "../_shared/checkout-recovery.ts"
import { holdoutArm, WIRED_HOLDOUT, WIRED_REMINDER_DELAY_MS, WIRED_SCHEDULED } from "../_shared/wired-cart-reminder.ts"
import { applyUnsub } from "../_shared/email-unsubscribe.ts"
import { tagEmailHtml, tagEmailText } from "../_shared/email-utm.ts"
// Print-gift offers (FPEA 2027, 2026-10-30; Back-to-School Week 2027, 2026-11-20;
// _shared/sale-offers.ts): a printed set bought under one gifts its band's Starter
// Unit (no credit, ever). Only sessions with metadata.offer reach it.
import { printGiftOfferFromMetadata, type SaleOffer } from "../_shared/sale-offers.ts"
import { queueOfferGiftStarters } from "../_shared/fpea-gift.ts"
// Eden's Table Online Year, OY3 (punch #472, 2026-11-25): grant the licenses, close them on a
// refund or dispute, flag an out-of-area card. Dark: only create-checkout's Online Year branch
// (behind ONLINE_YEAR_ENABLED / the preview token) writes lookup_key online_year_cart.
import { ONLINE_YEAR_CART_KEY } from "../_shared/online-year-checkout.ts"
import { sendOnlineYearOrderEmails } from "../_shared/online-year-email-send.ts"
import {
  closeOnlineYearLicenses,
  handleOnlineYearPurchase,
  noteOnlineYearPartialRefund,
  type OnlineYearCloseDeps,
  type OnlineYearGrantDeps,
} from "../_shared/online-year-webhook.ts"

/**
 * Normalize a constitution identifier to a guide-registry slug.
 *
 * Three formats are in circulation for the same eight patterns:
 *   - registry keys       "pressure-cooker"       (what constitution-pdf accepts)
 *   - eden_patterns rows  "the_pressure_cooker"   (the DB canon)
 *   - display labels      "Hot / Damp / Tense"    (NOT resolvable; use the nickname)
 *
 * This bridges the first two. Labels are handled by the nickname lookup instead.
 */
function normalizeGuideSlug(raw: string): string {
  return raw.toLowerCase().trim().replace(/^the[_-]/, "").replace(/_/g, "-")
}

// Live key and secret here; the TEST key and secret only inside stripe-webhook-e2e.
const stripe = new Stripe(stripeSecretKey(), {
  apiVersion: "2024-12-18.acacia",
  httpClient: Stripe.createFetchHttpClient(),
})

const webhookSecret = stripeWebhookSecret()

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")
// GA4 Measurement Protocol secret (GA Admin > Data streams > Measurement Protocol API
// secrets). Absent: every payment is marked ga4_status = 'skipped_no_secret'.
const GA4_MP_API_SECRET = Deno.env.get("GA4_MP_API_SECRET") ?? ""
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

// Admin client — webhook has no user context, so we use the service role key
// to write freely to `profiles`, `quiz_completions`, and `orders`
// (bypasses RLS).
const adminClient = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
)

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

// D5 (2026-11-10, Lane 2 audit area 2): every way the attached Guide PDF can fail to
// go out now emails the founder. Before, each one was console-only while the order
// already read `delivered`, so a buyer could go without the PDF and nobody knew.
// notifyFounder never throws, so the webhook still answers 200.
async function guidePdfFailed(email: string, reason: string): Promise<void> {
  console.error(`sendGuidePdf: ${reason}`)
  await notifyFounder(
    "Deep-Dive Guide PDF did NOT reach a buyer",
    [
      "A Constitutional Deep-Dive Guide purchase went through, but the emailed PDF copy did not go out.",
      "",
      `Buyer: ${email}`,
      `Why: ${reason}`,
      "",
      "The payment and order are fine. Only the PDF email is missing. Check that they can open their guide, and send them the PDF by hand (or ask Claude to) if they cannot.",
    ].join("\n"),
  )
}

// Deliver the buyer's pattern-specific Deep-Dive Guide PDF by email immediately on
// purchase, so a buyer
// never depends on the client-rendered /guide page (which can render blank when
// opened from a mobile email browser). Best-effort: the webhook still returns 200
// (the purchase must not fail), and every failure is reported (guidePdfFailed).
async function sendGuidePdf(
  email: string,
  constitutionType: string | null,
  constitutionNickname: string | null,
): Promise<void> {
  try {
    if (!RESEND_API_KEY) {
      // notifyFounder needs the same key, so it can only log here; still routed
      // through the one helper so every exit reads the same in the logs.
      await guidePdfFailed(email, "RESEND_API_KEY is missing; no guide email was sent")
      return
    }

    // Resolve the guide through the registry — the SAME path verify-session uses
    // to serve the on-site copy, so the emailed PDF can never disagree with it.
    //
    // The previous code passed session.metadata.constitution_type straight through
    // as if it were a slug (the old comment even said "the 8-pattern slug"). It is
    // not: it is a display label like "Hot / Damp / Tense", which matches neither a
    // registry key ("pressure-cooker") nor the legacy quadrant map, so
    // constitution-pdf 400'd on every purchase. constitution_nickname
    // ("The Pressure Cooker") IS registry-shaped and was in the metadata all along.
    const guide =
      getGuideByNickname(constitutionNickname ?? "") ??
      getGuideBySlug(normalizeGuideSlug(constitutionType ?? ""))

    // Deliberately NO default guide. The old code fell back to "frozen-knot", which
    // would email a paying customer a guide for a constitution they do not have.
    // Sending nothing is recoverable; sending the wrong paid content is not.
    if (!guide) {
      await guidePdfFailed(
        email,
        `could not tell which guide they bought (nickname=${JSON.stringify(constitutionNickname)}, ` +
          `type=${JSON.stringify(constitutionType)}), so nothing was sent rather than the wrong guide`,
      )
      return
    }
    const pdfType = guide.slug
    // constitution-pdf now requires the service role (it serves the paid guide);
    // authenticate this server-to-server fetch with the service-role key.
    const pdfRes = await fetch(`${SUPABASE_URL}/functions/v1/constitution-pdf?type=${encodeURIComponent(pdfType)}`, {
      headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
    })
    if (!pdfRes.ok) {
      await guidePdfFailed(email, `the PDF could not be built (constitution-pdf answered ${pdfRes.status} for ${pdfType})`)
      return
    }
    const pdfB64 = bytesToBase64(new Uint8Array(await pdfRes.arrayBuffer()))
    const html = `<!DOCTYPE html><html><body style=\"margin:0;padding:24px;background:#F5F0E8;font-family:Georgia,serif;color:#3D3832;\">`
      + `<table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E3DA;\">`
      + `<tr><td style=\"background:#2C3E2D;padding:28px 20px;text-align:center;\"><span style=\"font-family:Georgia,serif;font-size:13px;font-weight:bold;letter-spacing:4px;color:#C5A44E;\">THE EDEN INSTITUTE</span></td></tr>`
      + `<tr><td style=\"padding:32px 36px;font-size:16px;line-height:1.6;\">`
      + `<p style=\"margin:0 0 16px 0;\">Thank you. Your <strong>Constitutional Deep-Dive Guide</strong> is attached to this email as a PDF, so it is yours to keep, print, and return to anytime.</p>`
      + `<p style=\"margin:0 0 16px 0;\">Inside you will find your matched herbs and how to use them, your caution list, and the diet and lifestyle rhythms that keep your constitution in balance.</p>`
      + `<p style=\"margin:24px 0 4px 0;\">Grace and health,</p><p style=\"margin:0;font-weight:bold;\">Camila</p><p style=\"margin:4px 0 0 0;font-size:14px;\">The Eden Institute</p>`
      + `</td></tr></table></body></html>`
    const sendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Camila at The Eden Institute <hello@edeninstitute.health>",
        reply_to: "hello@edeninstitute.health",
        to: [email],
        subject: "Your Constitutional Deep-Dive Guide",
        // UTM tags on any edeninstitute.health link (hard gate 2026-10-28, email-utm.ts).
        html: tagEmailHtml(html, { medium: "nurture", campaign: "guide_delivery" }),
        attachments: [{ filename: "Eden-Institute-Constitutional-Deep-Dive-Guide.pdf", content: pdfB64 }],
      }),
    })
    if (!sendRes.ok) {
      const detail = (await sendRes.text().catch(() => "")).slice(0, 300)
      await guidePdfFailed(email, `Resend refused the email (${sendRes.status} ${detail})`)
    } else {
      console.log(`sendGuidePdf: delivered guide PDF (type=${pdfType}) to ${email}`)
    }
  } catch (err) {
    await guidePdfFailed(email, `unexpected error: ${err instanceof Error ? err.message : String(err)}`)
  }
}

serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 })
  }

  // ---------- 0. Admin-only deliberate error (Sentry end-to-end check) ----------
  // Verifies Sentry capture in production without touching Stripe. Requires the
  // PREORDER_ADMIN_TOKEN secret in the x-eden-sentry-test header; unauthenticated
  // requests fall through to normal signature verification (and fail there).
  const sentryTestHeader = req.headers.get("x-eden-sentry-test")
  const preorderAdminToken = Deno.env.get("PREORDER_ADMIN_TOKEN")
  if (sentryTestHeader && preorderAdminToken && sentryTestHeader === preorderAdminToken) {
    const testErr = new Error("Deliberate webhook test error (admin-triggered Sentry check)")
    console.error(testErr.message)
    await captureException(testErr, { function: "stripe-webhook", deliberate: true })
    return new Response(JSON.stringify({ sentry_test: "captured" }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    })
  }

  // ---------- 1. Verify Stripe signature ----------
  const signature = req.headers.get("Stripe-Signature")
  if (!signature) {
    console.error("Missing Stripe-Signature header")
    return new Response("Missing signature", { status: 400 })
  }

  const rawBody = await req.text()

  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    console.error("Signature verification failed:", message)
    return new Response(`Webhook signature verification failed: ${message}`, {
      status: 400,
    })
  }

  console.log(`Received event: ${event.type} (id: ${event.id})`)

  // E2E twin: test-mode events only, and only the ones a purchase produces (a dispute since
  // OY3, so the Online Year close can be proven with Stripe's test dispute card).
  if (E2E_MODE) {
    if (event.livemode) {
      console.error(`E2E webhook refused a LIVE event ${event.id}`)
      return new Response("Live events are not accepted here", { status: 400 })
    }
    if (event.type !== "checkout.session.completed" && event.type !== "charge.refunded" &&
      event.type !== "charge.dispute.created") {
      return new Response(JSON.stringify({ received: true, e2e_ignored: event.type }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      })
    }
    if (event.type === "checkout.session.completed" &&
      !isE2eMetadata((event.data.object as Stripe.Checkout.Session).metadata)) {
      console.log(`E2E webhook ignored ${event.id}: session is not stamped e2e_test`)
      return new Response(JSON.stringify({ received: true, e2e_ignored: "not an e2e session" }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      })
    }
  }

  // ---------- 2. Idempotency gate: skip events already fully processed ----------
  try {
    const { proceed, inProgress } = await claimStripeEvent(adminClient, { id: event.id, type: event.type, payload: event })
    if (inProgress) {
      // (2026-11-17, Lane 2 area 1 A5) Another delivery of this event is still running.
      // A non-2xx makes Stripe retry later; running both at once could send an email twice.
      console.log(`Event ${event.id} (${event.type}) is still being processed by another delivery; asking Stripe to retry.`)
      return new Response(JSON.stringify({ received: true, in_progress: true }), {
        headers: { "Content-Type": "application/json" },
        status: 409,
      })
    }
    if (!proceed) {
      console.log(`Event ${event.id} (${event.type}) already processed; skipping.`)
      return new Response(JSON.stringify({ received: true, duplicate: true }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      })
    }
  } catch (err) {
    // If the ledger write itself fails, process anyway: a rare duplicate is safer than a
    // dropped event, and the order UNIQUE + message_log guard still prevent double effects.
    console.error(`stripe_events claim failed for ${event.id}:`, err instanceof Error ? err.message : String(err))
  }

  // ---------- 3. Dispatch by event type ----------
  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription
        await logSubscriptionEvent(event, subscription)
        await reconcileSubscription(subscription)
        break
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription
        await logSubscriptionEvent(event, subscription)
        await handleSubscriptionDeleted(subscription)
        break
      }

      // Money actually moving on a subscription. Previously UNHANDLED, which is why a
      // subscriber's payments were invisible: customer.subscription.* says the state
      // changed, invoice.paid says we got paid. Renewals only ever emit the latter, so
      // every month after the first left no trace anywhere.
      case "invoice.paid":
      case "invoice.payment_succeeded": {
        await recordInvoicePayment(event, "paid")
        break
      }

      case "invoice.payment_failed": {
        // Recorded rather than ignored: a failed renewal is the start of involuntary
        // churn, and it is invisible from profiles alone.
        await recordInvoicePayment(event, "failed")
        break
      }

      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session
        if (session.mode === "subscription") {
          console.log(
            `Skipping checkout.session.completed for subscription session ${session.id} ` +
              `(reconciled by customer.subscription.* events)`,
          )
          break
        }
        if (session.mode !== "payment") {
          console.log(
            `Skipping checkout.session.completed with unexpected mode=${session.mode} ` +
              `(session ${session.id})`,
          )
          break
        }
        // Scholarship-program cart (2026-12-14): the card may be the program's, so the parent's name from
        // the cart replaces the billing name before anything below reads it. Ordinary sales: no change.
        applyFamilyName(session)
        // Ledger row for the money itself, separate from the order (which is the
        // fulfillment record). A one-off produces BOTH; a subscription renewal
        // produces only a payment. Revenue is sum(payments) either way.
        await recordOneOffPayment(event, session)

        await handleOneOffPayment(session, event.created)

        // Where the buyer came from (attr_* metadata stamped by create-checkout).
        // Best-effort and AFTER the sale is recorded: it can never fail an order.
        // Both writes are no-ops for sessions that carry no attribution.
        await stampPurchaseAttribution("orders", "stripe_checkout_session_id", session.id, session.metadata)
        await stampPurchaseAttribution("payments", "stripe_event_id", event.id, session.metadata)
        // "How did you hear about us?" (2026-11-24): the buyer's optional checkout pick, on the order.
        // Same rules as the attribution stamp: after the sale is recorded, never throws.
        await stampHeardAbout(session)

        // A paid cart that came back through a recovery link. Reporting only; never throws.
        await markCartRecovered(session)

        // The sale to Google Analytics, from here rather than the thank-you page, so
        // an ad blocker or a closed tab can no longer lose it. After the order exists
        // (its lines become the GA items). Never throws; E2E sessions are marked
        // skipped_test on their ledger row.
        await reportCheckoutToGa4(event, session)

        // Report the sale to Meta (server-side Conversions API). Deliberately
        // AFTER handleOneOffPayment and deliberately un-awaited for failure:
        // sendMetaCapiPurchase never throws, so ad reporting can never break
        // fulfillment. event_id is the session id, so Stripe webhook retries
        // dedupe at Meta instead of double-counting revenue.
        // Match-quality inputs. Meta scored the email-only version 3.2/10, which
        // meant ad-driven sales frequently failed to attribute to the click that
        // produced them. fbp/fbc ride in from the browser via checkout metadata;
        // the address fields are Stripe's own collection, previously discarded.
        // Never report an E2E test purchase to Meta.
        if (E2E_MODE) break
        // (2026-11-17, Lane 2 area 1 A8) Only a real paid sale: not an 'unpaid' session (a delayed
        // payment method) and not a free order.
        if (!isMetaReportablePurchase(session)) {
          console.log(`Meta purchase not reported for ${session.id}: payment_status=${session.payment_status}, amount_total=${session.amount_total}`)
          break
        }
        const billingAddr = session.customer_details?.address ?? null
        await sendMetaCapiPurchase({
          eventId: session.id,
          email: session.customer_details?.email ?? session.customer_email ?? null,
          amountTotalCents: session.amount_total ?? null,
          currency: session.currency ?? null,
          contentName: (session.metadata?.lookup_key as string | undefined) ?? null,
          fbp: (session.metadata?.fbp as string | undefined) ?? null,
          fbc: (session.metadata?.fbc as string | undefined) ?? null,
          billingName: session.customer_details?.name ?? null,
          city: billingAddr?.city ?? null,
          state: billingAddr?.state ?? null,
          postalCode: billingAddr?.postal_code ?? null,
          country: billingAddr?.country ?? null,
        })
        break
      }

      // Abandoned checkout (2026-09-28): one reminder email, only with the shopper's
      // promotional consent. Never throws; see handleCheckoutSessionExpired.
      case "checkout.session.expired": {
        await handleCheckoutSessionExpired(event.data.object as Stripe.Checkout.Session)
        break
      }

      case "charge.succeeded": {
        // Only LearnWorlds course purchases are recorded here; everything else
        // (our own Checkout Sessions, subscription invoices) is already ledgered by
        // the events above and is deliberately ignored to avoid double-counting.
        await recordLearnWorldsCourseSale(event, event.data.object as Stripe.Charge)
        break
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge
        // Stripe fires charge.refunded for PARTIAL refunds too; charge.refunded
        // is true only once the charge is FULLY refunded. A partial refund
        // (e.g. a goodwill shipping credit) must not kill fulfillment or
        // reopen a founding slot.
        // The MONEY is recorded either way. Only the ORDER is left alone on a partial:
        // a goodwill shipping credit must not kill fulfillment or reopen a founding
        // slot, but it is still money that left the business and the ledger has to
        // show it or revenue is overstated by exactly that amount.
        await recordRefund(event, charge)

        if (!charge.refunded) {
          console.log(
            `charge.refunded: partial refund, order unchanged ` +
              `(amount_refunded=${charge.amount_refunded}, charge=${charge.id})`,
          )
          // 2026-10-15 lifecycle plan: the buyer hears about a partial refund too (Stripe's own
          // refund receipts are off). Best effort: never fail a refund that already happened.
          await notifyPartialRefund(event, charge).catch((err) =>
            console.error(`partial refund email failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`)
          )
          // Online Year (OY3): a partial refund closes no license; the founder is told which order.
          const partialPi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id ?? null
          if (partialPi) {
            await noteOnlineYearPartialRefund(partialPi, onlineYearCloseDeps()).catch((err) =>
              console.error(`[pi=${partialPi}] online year partial-refund note failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`)
            )
          }
          break
        }
        const pi = typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id ?? null
        if (pi) {
          // Print-on-demand: stop the print if Lulu still can (inside its production
          // delay). Never throws; a refused cancel emails the founder.
          const luluCancel = await cancelLuluForRefund(adminClient, pi)
          if (luluCancel.outcome !== "no_order" && luluCancel.outcome !== "no_job") {
            console.log(`charge.refunded: Lulu cancel for pi=${pi}: ${luluCancel.outcome}${luluCancel.detail ? ` (${luluCancel.detail})` : ""}`)
          }
          // (2026-11-17, Lane 2 area 1 A7) What THIS refund returned: after an earlier partial
          // refund the final one only returns the rest, and the email must say that amount.
          const refundCents = await thisRefundCents(charge, event.data.previous_attributes, newestRefundOnCharge).catch(() => null)
          const applied = await applyRefundByPaymentIntent(adminClient, pi, { refundCents })
          console.log(`charge.refunded: ${applied ? "order -> refunded" : "no matching order"} (pi=${pi}, charge=${charge.id})`)
          if (applied) {
            // The refund changes purchase_status / founding on the Resend contact.
            const refundedOrder = await getOrderByPaymentIntent(adminClient, pi).catch(() => null)
            await syncPurchaseProperties(refundedOrder?.customer_email ?? null, `refund ${pi}`)
          }
          // A refunded Starter Unit takes its credit with it. The published
          // policy on /returns says so, and an uncancelled credit would let
          // someone buy the starter for $39, refund it, and still hold $39 off
          // the kit. Best-effort: the refund itself is already recorded, so a
          // failure here is logged loudly for manual cleanup rather than made
          // into a 500 that has Stripe retry a completed refund.
          await cancelCreditForRefundedStarter(pi).catch((err) =>
            console.error(
              `[pi=${pi}] starter credit cancellation after refund FAILED; ` +
                `the credit may still be live and should be deactivated by hand: ` +
                (err instanceof Error ? err.message : String(err)),
            )
          )
          // Online Year (OY3): a fully refunded order's licenses close. Same rule as the Starter
          // credit above: the refund is recorded, so a failure is logged loudly for hand cleanup
          // rather than a 500 that has Stripe retry a completed refund.
          await closeOnlineYearLicenses(pi, "refunded", onlineYearCloseDeps()).catch((err) =>
            console.error(
              `[pi=${pi}] online year license close after refund FAILED; close them by hand: ` +
                (err instanceof Error ? err.message : String(err)),
            )
          )
        } else {
          console.warn(`charge.refunded without payment_intent; charge=${charge.id}`)
        }
        break
      }

      // A chargeback (OY3): an Online Year order's licenses close and the founder is told. Any
      // other product is left alone (closeOnlineYearLicenses finds no Online Year order).
      // A failure THROWS so Stripe redelivers: nothing else happens on this event to repeat.
      case "charge.dispute.created": {
        const dispute = event.data.object as Stripe.Dispute
        const pi = typeof dispute.payment_intent === "string" ? dispute.payment_intent : dispute.payment_intent?.id ?? null
        if (!pi) {
          console.warn(`charge.dispute.created without payment_intent; dispute=${dispute.id}`)
          break
        }
        const closed = await closeOnlineYearLicenses(pi, "disputed", onlineYearCloseDeps())
        console.log(`charge.dispute.created: dispute=${dispute.id} pi=${pi} online year licenses closed=${closed.closed}`)
        break
      }

      default:
        console.log(`Unhandled event type: ${event.type}`)
    }

    await markEventProcessed(adminClient, event.id)

    return new Response(JSON.stringify({ received: true }), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    })
  } catch (err) {
    console.error(`Error processing ${event.type}:`, err)
    await markEventError(adminClient, event.id, err instanceof Error ? err.message : String(err)).catch(() => {})
    await captureException(err, { function: "stripe-webhook", event_type: event.type, event_id: event.id })
    const message = err instanceof Error ? err.message : "Unknown error"
    return new Response(JSON.stringify({ error: message }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    })
  }
})

// ---------- Subscription handlers (unchanged from prior version) ----------

// Log promotion-code redemptions to public.partner_referrals so each
// partner's code doubles as their sales counter. Upserts on subscription_id
// (subscription.updated re-touches the row with current status).
async function recordPartnerReferral(
  subscription: Stripe.Subscription,
  tier: string,
  lookupKey: string | null,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const subAny = subscription as any
  const discounts = [
    subAny.discount,
    ...(Array.isArray(subAny.discounts) ? subAny.discounts : []),
  ].filter((d) => d && typeof d === "object")
  const promoRef = discounts
    .map((d) => d.promotion_code)
    .find((p) => p != null)
  if (!promoRef) return

  const promoId = typeof promoRef === "string" ? promoRef : promoRef.id
  let code = typeof promoRef === "object" && promoRef?.code ? promoRef.code : null
  let couponId: string | null = null
  try {
    const promo = await stripe.promotionCodes.retrieve(promoId)
    code = promo.code
    couponId = typeof promo.coupon === "string" ? promo.coupon : promo.coupon?.id ?? null
  } catch (err) {
    console.warn(
      `promotionCodes.retrieve(${promoId}) failed: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }
  if (!code) code = promoId

  let email: string | null = null
  try {
    const customer = typeof subscription.customer === "string"
      ? await stripe.customers.retrieve(subscription.customer)
      : subscription.customer
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    email = (customer as any)?.email ?? null
  } catch (_err) {
    // email is enrichment only
  }

  const { error } = await adminClient.from("partner_referrals").upsert(
    {
      subscription_id: subscription.id,
      promo_code: code,
      promo_code_id: promoId,
      coupon_id: couponId,
      customer_email: email,
      tier,
      lookup_key: lookupKey,
      status: subscription.status,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "subscription_id" },
  )
  if (error) throw new Error(error.message)
  console.log(
    `partner referral logged: code=${code} sub=${subscription.id} tier=${tier}`,
  )
}


async function reconcileSubscription(subscription: Stripe.Subscription) {
  let fresh: Stripe.Subscription
  try {
    fresh = await stripe.subscriptions.retrieve(subscription.id)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    console.warn(
      `stripe.subscriptions.retrieve(${subscription.id}) failed, ` +
        `falling back to event payload: ${message}`,
    )
    fresh = subscription
  }

  const userId = await resolveSupabaseUserId(fresh)
  if (!userId) {
    console.error(
      `Could not resolve Supabase user for subscription ${fresh.id} ` +
        `(customer: ${fresh.customer})`,
    )
    return
  }

  const firstItem = fresh.items.data[0]
  const priceLookupKey = firstItem?.price.lookup_key ?? null
  const tier = tierFromLookupKey(priceLookupKey)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const subAny = fresh as any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const itemAny = firstItem as any
  const periodStart = itemAny?.current_period_start ?? subAny.current_period_start
  const periodEnd = itemAny?.current_period_end ?? subAny.current_period_end

  const update = {
    stripe_subscription_id: fresh.id,
    subscription_tier: tier,
    subscription_status: fresh.status,
    current_period_start: toIso(periodStart),
    current_period_end: toIso(periodEnd),
    cancel_at_period_end: fresh.cancel_at_period_end,
  }

  // Partner attribution (2026-07-09): if this subscription redeemed a
  // promotion code, log it — the per-partner code IS the attribution.
  // Best-effort: a referral-log failure must never block tier reconcile.
  try {
    await recordPartnerReferral(fresh, tier, priceLookupKey)
  } catch (err) {
    console.error(
      `partner referral log failed for ${fresh.id}: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }

  const { error } = await adminClient
    .from("profiles")
    .update(update)
    .eq("user_id", userId)

  if (error) {
    throw new Error(`profiles update failed: ${error.message}`)
  }

  console.log(
    `Reconciled profile for user ${userId}: ` +
      `tier=${tier}, status=${fresh.status}, cancel_at_period_end=${fresh.cancel_at_period_end}`,
  )
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription) {
  const userId = await resolveSupabaseUserId(subscription)
  if (!userId) {
    console.error(
      `Could not resolve user for deleted subscription ${subscription.id}`,
    )
    return
  }

  const { data: profile, error: readError } = await adminClient
    .from("profiles")
    .select("stripe_subscription_id")
    .eq("user_id", userId)
    .maybeSingle()

  if (readError) {
    throw new Error(`profiles read failed: ${readError.message}`)
  }

  // A user can write their own profiles.stripe_subscription_id, so a mismatch alone
  // is not proof they moved to another plan. Only skip the downgrade when Stripe
  // confirms the other id is a live subscription of this same customer.
  if (profile?.stripe_subscription_id && profile.stripe_subscription_id !== subscription.id) {
    const customerId = (c: string | { id: string } | null): string | null =>
      c == null ? null : typeof c === "string" ? c : c.id
    let otherIsLive = false
    try {
      const other = await stripe.subscriptions.retrieve(profile.stripe_subscription_id)
      const sameCustomer = customerId(other.customer) !== null &&
        customerId(other.customer) === customerId(subscription.customer)
      otherIsLive = sameCustomer &&
        ["active", "trialing", "past_due", "unpaid", "paused", "incomplete"].includes(other.status)
    } catch (_err) {
      otherIsLive = false // unknown or foreign id: treat as not live
    }
    if (otherIsLive) {
      console.log(
        `Ignoring delete for ${subscription.id}; user ${userId} is now on a different subscription (${profile.stripe_subscription_id})`,
      )
      return
    }
    console.warn(
      `Profile for user ${userId} pointed at ${profile.stripe_subscription_id}, which is not a live subscription of this customer; downgrading for ended ${subscription.id}`,
    )
  }

  const { error } = await adminClient
    .from("profiles")
    .update({
      subscription_tier: "free",
      subscription_status: "canceled",
      stripe_subscription_id: null,
      cancel_at_period_end: false,
      current_period_start: null,
      current_period_end: null,
    })
    .eq("user_id", userId)

  if (error) {
    throw new Error(`profiles downgrade failed: ${error.message}`)
  }

  console.log(`Downgraded user ${userId} to free (subscription ${subscription.id} ended)`)
}

// ---------- One-off payment dispatcher ----------

/**
 * Resolve a preorder session's cart lines, most-authoritative source first:
 *   1. Stripe line_items expansion — real price IDs map back to (sku, isFounding) via
 *      productForPriceId; quantities and unit amounts are what Stripe actually billed.
 *   2. metadata.preorder_cart (JSON stamped by create-checkout) + metadata.is_founding.
 *   3. metadata.preorder_sku alone as a single qty-1 line (the pre-cart shape).
 */
async function resolvePreorderLineItems(
  session: Stripe.Checkout.Session,
  preorderSku: string,
  isFounding: boolean,
): Promise<ResolvedLineItem[]> {
  try {
    const expanded = await stripe.checkout.sessions.retrieve(session.id, {
      expand: ["line_items.data.price"],
    })
    const lines = expanded.line_items?.data ?? []
    const items: ResolvedLineItem[] = []
    for (const li of lines) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const price = li.price as any
      const resolved = productForPriceId(price?.id)
      if (!resolved) {
        console.warn(
          `preorder session ${session.id}: line price ${price?.id ?? "(none)"} not a known preorder price`,
        )
        continue
      }
      items.push({
        sku: resolved.sku,
        isFounding: resolved.isFounding,
        quantity: li.quantity ?? 1,
        unitPriceCents: typeof price?.unit_amount === "number" ? price.unit_amount : null,
      })
    }
    // Accept the expansion only if EVERY billed line resolved (shipping is a
    // shipping_option, never a line, so counts must match exactly). A partial
    // resolution means a price ID diverged from order-config (e.g. a runtime price
    // swap in the products table); recording the partial cart would silently drop
    // paid lines, so fall back to the checkout metadata instead.
    if (items.length > 0 && items.length === lines.length) return items
    console.warn(
      `preorder session ${session.id}: resolved ${items.length}/${lines.length} expanded lines; falling back to metadata`,
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    console.warn(`preorder session ${session.id}: line_items expansion failed (${message}); falling back to metadata`)
  }

  const rawCart = session.metadata?.preorder_cart
  if (typeof rawCart === "string" && rawCart) {
    try {
      const parsed = JSON.parse(rawCart)
      if (Array.isArray(parsed)) {
        const items = parsed
          .filter((c) => typeof c?.sku === "string" && Number.isInteger(c?.qty) && c.qty > 0)
          .map((c) => ({ sku: c.sku as string, isFounding, quantity: c.qty as number }))
        if (items.length > 0) return items
      }
    } catch {
      // fall through to the single-sku shape
    }
  }

  return [{ sku: preorderSku, isFounding, quantity: 1 }]
}

/**
 * Project purchase_status + founding onto the buyer's Resend contact (nurture
 * roadmap Phase 1, 2026-09-03). Reads the SAME view the nightly
 * contact-properties-sync uses (resend_contact_state_computed), so the webhook
 * can never disagree with it about what "preordered" or "founding" means.
 *
 * Best-effort by design: the order is already recorded and the buyer already
 * charged, so a Resend hiccup must never 500 the webhook and make Stripe retry
 * completed work. A buyer who never joined the list has no row in the view and
 * is skipped; they are a customer, not a marketing contact.
 */
async function syncPurchaseProperties(email: string | null | undefined, context: string): Promise<void> {
  // E2E test purchases must not change anyone's Resend contact.
  if (E2E_MODE) return
  const normalized = (email ?? "").trim().toLowerCase()
  if (!normalized) return
  try {
    const { data, error } = await adminClient
      .from("resend_contact_state_computed")
      .select("first_name, purchase_status, founding")
      .eq("email", normalized)
      .maybeSingle()
    if (error) throw error
    if (!data) {
      console.log(`[${context}] ${normalized} is not a reachable list contact; purchase properties not written`)
      return
    }
    const result = await setContactProperties(
      normalized,
      { purchase_status: data.purchase_status, founding: data.founding },
      { firstName: data.first_name, createIfMissing: false },
    )
    if (!result.ok) {
      console.warn(`[${context}] Resend purchase properties write failed: ${result.status} ${result.error ?? ""}`)
    }
  } catch (err) {
    console.error(`[${context}] purchase properties sync threw:`, err instanceof Error ? err.message : String(err))
  }
}

/**
 * The session plus the card brand and last 4, for the itemized receipt (Utah's ESA
 * program requires the last 4). orders has no card column, so this rides on
 * orders.raw as eden_payment_card, where receipt.ts reads it for both the print
 * confirmation and the Starter delivery drain. Best effort: a Stripe error or a
 * non-card payment returns the session untouched and the receipt omits the line.
 */

// A confirmation the buyer never got must not be final (audit 2026-11-06, A4).
// dispatchTransitionMessages logs a failed send and carries on, so the sale and the
// print job are never held up by email. This runs AFTER the branch's real work: if an
// order email failed and has not been sent since, it fails the request, the outer
// catch logs it to Sentry, and Stripe redelivers the event (live mode retries for up
// to three days). The redelivery repeats only what is missing: the order, its items
// and the Lulu job are idempotent, and message_log skips any email already sent.
// A failed READ of message_log never fails a sale; it is logged and ignored.
async function failIfOrderEmailUnsent(orderId: string, label: string): Promise<void> {
  const { data, error } = await adminClient
    .from("message_log")
    .select("channel, template_key, triggered_by_status, status")
    .eq("order_id", orderId)
  if (error) {
    console.error(`[${label}] message_log re-check failed, not retrying on it: ${error.message}`)
    return
  }
  const missing = unsentOrderEmails(data ?? [])
  if (missing.length > 0) {
    throw new Error(`order ${label}: email not sent (${missing.join(", ")}); failing so Stripe redelivers and it is retried`)
  }
}

async function withPaymentCard(session: Stripe.Checkout.Session): Promise<Stripe.Checkout.Session> {
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : null
  if (!pi) return session
  try {
    const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] })
    const charge = intent.latest_charge
    const card = charge && typeof charge === "object" ? charge.payment_method_details?.card : null
    if (!card?.last4) return session
    return { ...session, eden_payment_card: { brand: card.brand ?? null, last4: card.last4 } } as Stripe.Checkout.Session
  } catch (err) {
    console.warn(`[${session.id}] card lookup for the receipt failed; receipt omits it: ${err instanceof Error ? err.message : String(err)}`)
    return session
  }
}

async function handleOneOffPayment(session: Stripe.Checkout.Session, eventCreated?: number) {
  // ---- Branch 0a: Back to Eden PDF (2026-09-25) ----
  // Detected by book_digital_sku, stamped only by create-checkout's book branch.
  const bookSku = (session.metadata?.book_digital_sku as string | undefined) ?? null
  if (bookSku) {
    await handleBookDigitalPurchase(session, bookSku)
    return
  }

  // ---- Branch 0b: print shop (Lulu print-on-demand books) ----
  // Detected by the print_sku metadata stamped by create-checkout's print branch.
  // Record the order (is_preorder=false, fulfillment='lulu'), paid -> ready_to_fulfill
  // (fires the order confirmation), queue the Lulu job, kick lulu-submit. The sale
  // is recorded first. The KICK is best-effort (the cron drain recovers a missed
  // kick), but a missing lulu_jobs row is not: lulu-submit scans only lulu_jobs, so
  // a job that was never queued is invisible to the drain. A failed re-read or
  // enqueue therefore fails the request and Stripe redelivers the event; every step
  // before it is idempotent (audit 2026-11-06, A3).
  const printSku = (session.metadata?.print_sku as string | undefined) ?? null
  if (printSku) {
    if (session.payment_status !== "paid") {
      console.warn(`print shop session ${session.id} completed with payment_status=${session.payment_status}; order NOT recorded`)
      return
    }
    const items = await resolvePrintLineItems(session, printSku)
    // Heavy orders (2026-09-26): the address was checked by create-checkout and
    // locked on a Customer, so Checkout collected none and shipping_details is
    // empty. The checked address rides in metadata; use it for the order row.
    // deno-lint-ignore no-explicit-any
    const s = session as any
    const collected = s.shipping_details ?? s.collected_information?.shipping_details ?? null
    const locked = collected ? null : shippingDetailsFromMetadata(session.metadata)
    const sessionForOrder = locked ? { ...(await withPaymentCard(session)), shipping_details: locked } : await withPaymentCard(session)
    const orderNumber = await recordRetailOrderFromSession(adminClient, sessionForOrder, items, { fulfillment: "lulu" })
    // Backstop: a heavy parcel ships GROUND_HD, which cannot reach a PO box or an
    // APO/FPO/DPO address. create-checkout refuses those before payment, so this
    // should never fire; if it does (an old tab, a hand-built request), tell the
    // founder at once, inside the 48-hour window, rather than letting Lulu fail.
    const finalAddress = (collected ?? locked)?.address ?? null
    if (likelyNeedsGround(items.map((i) => ({ sku: i.sku, qty: i.quantity }))) && isGroundUndeliverable(finalAddress)) {
      console.error(`[${session.id}] heavy print order ${orderNumber ?? ""} has a PO box / military address; Lulu ground cannot deliver`)
      runInBackground(notifyFounder(
        `Heavy order ${orderNumber ?? session.id} ships to a PO box or APO address`,
        `Order ${orderNumber ?? session.id} is heavy enough that Lulu ships it by ground (FedEx home delivery), ` +
          `and its address looks like a PO box or an APO/FPO/DPO address, which ground cannot reach.\n\n` +
          `Address: ${JSON.stringify(finalAddress)}\n\n` +
          `Please reach out to the buyer for a street address, or refund, within the 48-hour window before printing.`,
      ))
    }
    await syncPurchaseProperties(session.customer_details?.email ?? session.customer_email, session.id)

    const printPi = typeof session.payment_intent === "string" ? session.payment_intent : null
    if (orderNumber && printPi) {
      try {
        await stripe.paymentIntents.update(printPi, { metadata: { order_number: orderNumber } })
      } catch (err) {
        console.error(`order_number writeback failed for ${orderNumber} on ${printPi}:`, err instanceof Error ? err.message : String(err))
      }
    }

    const { data: orderRow, error: orderErr } = await adminClient
      .from("orders").select("id").eq("stripe_checkout_session_id", session.id).maybeSingle()
    // Print-gift offer (FPEA, Back-to-School Week): the gifted Starter(s). Before the
    // early returns below, so a failed re-read or an E2E order still gets them (E2E
    // buys as hello@, so the gift email goes there too and proves the rail). Never throws.
    const giftOffer = printGiftOfferFromMetadata(session.metadata)
    if (giftOffer) {
      await giveOfferStarters(giftOffer, session, items.map((i) => i.sku), orderRow?.id ?? null, orderNumber)
    }
    if (orderErr || !orderRow?.id) {
      // Throw, so Stripe redelivers: returning here left a paid order with no Lulu job.
      throw new Error(`[${session.id}] print order recorded but could not be re-read to queue its Lulu job: ${orderErr?.message ?? "no row"}`)
    }
    // A Starter credit spent on this printed set (2026-11-22): mark it redeemed.
    // Best effort and idempotent; never throws (see recordCreditRedemption).
    await recordCreditRedemption(session, orderRow.id)
    // E2E: the order and its confirmation are real rows, but NOTHING goes to Lulu.
    // No lulu_jobs row means lulu-submit has nothing to claim, so no print is bought.
    if (E2E_MODE) {
      console.log(`[${session.id}] E2E order ${orderNumber ?? orderRow.id} recorded; Lulu job deliberately NOT queued`)
      // The E2E confirmation is real (it lands in hello@), so it is checked like a live one.
      await failIfOrderEmailUnsent(orderRow.id, orderNumber ?? session.id)
      return
    }
    try {
      const { queued } = await enqueueLuluJob(adminClient, orderRow.id)
      console.log(`[${session.id}] Lulu job ${queued ? "queued" : "already queued"} for order ${orderNumber ?? orderRow.id}`)
    } catch (err) {
      // The order exists and the buyer has been emailed, but with no lulu_jobs row
      // nothing will ever print: lulu-submit scans only lulu_jobs, so the drain cannot
      // see it. Fail the request so Stripe redelivers (the outer catch logs it to
      // Sentry and marks the event 'error', which claimStripeEvent lets run again).
      // The redelivery repeats nothing that is done: the order, its items, the
      // confirmation (message_log) and the job (enqueueLuluJob) are all idempotent.
      throw new Error(`[${session.id}] Lulu job could not be queued: ${err instanceof Error ? err.message : String(err)}`)
    }
    runInBackground(kickLuluSubmit(orderRow.id))
    await failIfOrderEmailUnsent(orderRow.id, orderNumber ?? session.id)
    return
  }

  // ---- Branch 0: founding-preorder products (Sprouts Kit, Student Notebook, ...) ----
  // Detected by the preorder_sku metadata stamped at checkout. Full lifecycle: record the
  // order + one line item per cart line, transition to preorder_hold, and fire the
  // confirmation email/SMS. Line items come from Stripe's expansion (billing truth: real
  // price IDs, quantities, unit amounts); the preorder_cart metadata JSON is the fallback,
  // then the single preorder_sku itself, so a session is never dropped on the floor.
  const preorderSku = (session.metadata?.preorder_sku as string | undefined) ?? null
  if (preorderSku) {
    // Async payment methods fire checkout.session.completed before money moves.
    // Only payment_status "paid" may record an order and tell the family their
    // card was charged. (Klarna and Affirm are enabled too since 2026-09-17; both
    //  confirm immediately, so a completed session is still "paid". This guards drift.)
    if (session.payment_status !== "paid") {
      console.warn(
        `preorder session ${session.id} completed with payment_status=` +
          `${session.payment_status}; order NOT recorded`,
      )
      return
    }
    const isFounding = session.metadata?.is_founding === "true"
    const items = await resolvePreorderLineItems(session, preorderSku, isFounding)
    const orderNumber = await recordPreorderFromSession(adminClient, session, items)

    // Resend contact: purchase_status -> preordered, founding -> true/false.
    await syncPurchaseProperties(session.customer_details?.email ?? session.customer_email, session.id)

    // Echo the order number back onto the PaymentIntent.
    //
    // order_number is a column DEFAULT off order_number_seq, so it does not exist until
    // the order row is inserted, which is here, after payment. Stripe therefore cannot
    // carry it at session creation and the Dashboard shows a payment with no human handle
    // on it. /returns tells customers to quote their order number in any email, so without
    // this a support request reading "about ET-1004" cannot be found in Stripe at all.
    //
    // Metadata updates merge by key, so this adds order_number without disturbing the
    // preorder metadata create-checkout already stamped (cart, acceptance evidence,
    // preorder_test). Best-effort by design: the order is already recorded and the customer
    // already emailed, so a Stripe hiccup here must never 500 the webhook and trigger a
    // retry of work that is done.
    const preorderPi = typeof session.payment_intent === "string" ? session.payment_intent : null
    if (orderNumber && preorderPi) {
      try {
        await stripe.paymentIntents.update(preorderPi, { metadata: { order_number: orderNumber } })
      } catch (err) {
        console.error(
          `order_number writeback failed for ${orderNumber} on ${preorderPi}:`,
          err instanceof Error ? err.message : String(err),
        )
      }
    }
    // If this kit was bought with a Starter Unit credit, close the loop.
    //
    // create-checkout stamps the promotion code id into session metadata on the
    // credit path, and since 2026-11-22 the discount actually on the session is read
    // too (a new, unbound code can also be typed into Stripe's own field, which
    // leaves no metadata). markCreditRedeemed is a compare-and-set on redeemed_at,
    // so a Stripe retry reports no-op instead of overwriting the original
    // timestamp, which the starter-to-purchase conversion metric is computed from.
    //
    // Best-effort: the kit order is already recorded and the buyer already
    // charged, so a failure here is a reporting gap, never a reason to 500 and
    // have Stripe retry a completed order. `undefined` = look the order id up.
    await recordCreditRedemption(session, undefined)

    // Founder milestone pings (250/400/475/490/cap) ride the recording path so the
    // final ping lands at the actual flip moment, and this call also advances the
    // one-way founding latch at payment time. Best-effort: a milestone or Resend
    // failure must never 500 the webhook and make Stripe retry a recorded order.
    //
    // The cap milestone is ALSO what runs the starter-credit phase transition, so
    // there is no separate 500-unit monitor, no cron and no polling: the trigger
    // is the same latch that flips the price.
    try {
      await notifyFoundingMilestones(adminClient, stripe)
    } catch (err) {
      console.error("founding milestone check failed:", err instanceof Error ? err.message : String(err))
    }
    return
  }

  // ---- Resolve email (purchaser identity for attribution) ----
  const rawEmail =
    session.customer_details?.email ??
    session.customer_email ??
    (session.metadata?.email as string | undefined) ??
    null
  const email = rawEmail?.toLowerCase().trim() || null

  // ---- Resolve lookup_key (which product was bought) ----
  let lookupKey: string | null =
    (session.metadata?.lookup_key as string | undefined) ?? null

  if (!lookupKey) {
    try {
      const expanded = await stripe.checkout.sessions.retrieve(session.id, {
        expand: ["line_items.data.price"],
      })
      const firstItem = expanded.line_items?.data?.[0]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lookupKey = (firstItem?.price as any)?.lookup_key ?? null
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error"
      console.warn(
        `Failed to expand line_items for session ${session.id}: ${message}`,
      )
    }
  }

  if (!lookupKey) {
    console.warn(
      `checkout.session.completed (mode=payment) without resolvable lookup_key; ` +
        `cannot dispatch product. session=${session.id} email=${email ?? "(none)"}`,
    )
    return
  }

  // ---- Dispatch by product class ----
  // Founders Edition rails removed 2026-09-15; recoverable from git history.
  // Branch 1 (two_band_bundle: order row + user provisioning + bundle-buyer flag)
  // and Branch 2 (sprouts_complete / seedlings_complete / nb_addon: order row)
  // lived here. Those products went off sale 2026-09-12 and create-checkout
  // refuses their lookup_keys, so no new session can reach this point with one;
  // a stray one now logs as an unhandled lookup_key below.

  // Branch 2b: Eden's Table Starter Unit ($39 digital), any band. The band comes
  // from the purchased lookup_key and nothing else (2026-09-23).
  const starterBand = starterBandForLookupKey(lookupKey)
  if (starterBand) {
    await handleStarterUnitPurchase(session, email, starterBand)
    return
  }

  // Branch 2c: Fearfully & Wonderfully Wired cart (W6, 2026-11-19). create-checkout
  // verified the family, children and upgrade gate before charging; this records the
  // sale and grants the unlocks + PDF jobs in one transaction (wired_grant_purchase).
  if (lookupKey === WIRED_CART_KEY) {
    await handleWiredPurchase(session, email)
    return
  }

  // Branch 2d: Eden's Table Online Year cart (OY3, 2026-11-25; dark). create-checkout checked
  // the band, the children, first child vs sibling and the country before charging; this
  // records the sale and grants one license per child (online_year_grant_purchase). A failed
  // grant THROWS so Stripe redelivers; see _shared/online-year-webhook.ts.
  if (lookupKey === ONLINE_YEAR_CART_KEY) {
    const outcome = await handleOnlineYearPurchase(session, eventCreated, onlineYearGrantDeps(session, email))
    console.log(`[${session.id}] online year outcome: ${JSON.stringify(outcome)}`)
    // OY8 (2026-11-28): the family's order email (approved Email 1, or Email 2 for a sibling-only order), only
    // when licenses were just granted and none was closed by a dispute. Never throws; idempotency keys per order
    // and license mean a redelivered event sends nothing twice. Licenses exist only after a granted outcome, and
    // none exist before launch, so nothing is sent while the Online Year is dark (E2E: the forced founder buyer).
    if (outcome.status === 'granted' && outcome.inserted > 0 && outcome.closedDisputed === 0) {
      const mail = await sendOnlineYearOrderEmails(adminClient, outcome.orderId, RESEND_API_KEY ?? '')
      console.log(`[${session.id}] online year emails: ${JSON.stringify(mail)}`)
    }
    return
  }

  // Branch 3: one-off DIGITAL products (Deep-Dive Guide, future courses).
  //
  // Order of operations here is deliberate and was previously wrong:
  //   1. RECORD THE SALE. Always, first, before anything that can bail out.
  //   2. Attribute it to a quiz row (best effort).
  //   3. Deliver the product. Never conditional on step 2.
  //
  // The old flow did only step 2, then step 3 gated on it succeeding. Two
  // consequences, both real and both hit in production:
  //   - purchased_guide is a BOOLEAN on quiz_completions, so a second purchase by
  //     the same email overwrote the first. Two $4.99 sales were indistinguishable
  //     from one, and neither amount, date, nor which guide was stored anywhere.
  //   - a buyer with NO matching quiz row (bought without taking the quiz, or used
  //     a different address) hit an early return that skipped sendGuidePdf. They
  //     paid and received nothing.
  let column: "purchased_guide" | "purchased_course" | null = null
  if (lookupKey === "deep_dive_guide") {
    column = "purchased_guide"
  } else if (lookupKey.startsWith("course_")) {
    column = "purchased_course"
  }

  if (!column) {
    console.log(
      `checkout.session.completed with unhandled lookup_key='${lookupKey}'; ` +
        `session=${session.id} email=${email ?? "(none)"}`,
    )
    return
  }

  // Async payment methods fire checkout.session.completed before money moves
  // (payment_status "unpaid"). Refuse only that case: "no_payment_required"
  // (a 100%-off promo) is a legitimate free delivery. Cards-only today; guards drift.
  if (session.payment_status === "unpaid") {
    console.warn(`digital session ${session.id} completed with payment_status=unpaid; order NOT recorded, product NOT delivered`)
    return
  }

  // 1. The sale itself. Idempotent on the session id, so a Stripe retry is a no-op.
  await recordDigitalOrder(session, lookupKey, email)
  await syncPurchaseProperties(email, session.id)

  // 2. Attribution. Best effort: a missing quiz row is a reporting gap, not a
  //    reason to withhold a paid product, so this never returns early any more.
  if (email) {
    const { data: updated, error } = await adminClient
      .from("quiz_completions")
      .update({ [column]: true })
      .ilike("email", escapeLikePattern(email))
      .select("id")

    if (error) {
      // Still not fatal to delivery: log loudly and carry on to step 3.
      console.error(`quiz_completions ${column} flip failed for email=${email}: ${error.message}`)
    } else if ((updated?.length ?? 0) === 0) {
      console.warn(
        `no quiz_completions row matched email=${email}; ${column} not flipped ` +
          `(the sale IS recorded in orders). session=${session.id}`,
      )
    } else {
      console.log(
        `flipped ${column}=true on ${updated!.length} quiz_completions row(s) ` +
          `for email=${email}, lookup_key=${lookupKey}, session=${session.id}`,
      )
    }
  } else {
    console.warn(`digital purchase without email; recorded but unattributed. session=${session.id}`)
  }

  // 3. Delivery. Unconditional for guides: they paid, so they get it.
  if (column === "purchased_guide" && email) {
    await sendGuidePdf(
      email,
      (session.metadata?.constitution_type as string | undefined) ?? null,
      (session.metadata?.constitution_nickname as string | undefined) ?? null,
    )
  }
}

// ---------- Digital order recording ----------

/**
 * Record a one-off DIGITAL sale (guide, course) in the orders table, so revenue is
 * countable and repeat purchases are distinguishable.
 *
 * Two fields matter and are easy to get wrong:
 *   - is_preorder MUST be false. It defaults to true, and preorder_broadcast_list
 *     selects on it: a guide buyer would otherwise receive kit manufacturing updates.
 *   - status is 'delivered', not 'paid'. A digital good is delivered at purchase, and
 *     'paid' would park it in the fulfillment queue forever looking unshipped.
 *
 * Idempotent on stripe_checkout_session_id. Throws on a real DB error so Stripe
 * retries, which is safe because the upsert ignores duplicates.
 */
async function recordDigitalOrder(
  session: Stripe.Checkout.Session,
  lookupKey: string,
  email: string | null,
  // OY3: the Online Year names its own order (_shared/online-year-grant.ts onlineYearOrderLabel).
  labelOverride?: string,
) {
  const nickname = (session.metadata?.constitution_nickname as string | undefined) ?? null
  // 2026-09-12: the Starter Unit used to fall through to the raw key
  // "sprouts_starter_unit", which is what buyers and scholarship reviewers saw.
  const label = labelOverride ? labelOverride : lookupKey === "deep_dive_guide"
    ? `Deep-Dive Guide${nickname ? `: ${nickname}` : ""}`
    : starterBandForLookupKey(lookupKey)
      ? starterOrderLabel(lookupKey)
      : lookupKey.startsWith("wired_")
        ? wiredOrderLabel(lookupKey, Number(session.metadata?.wired_extra_children ?? 0) || 0)
        : BOOK_RECEIPT_NAMES[lookupKey] ?? lookupKey

  const { error } = await adminClient.from("orders").upsert({
    stripe_checkout_session_id: session.id,
    stripe_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : null,
    stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id ?? null,
    customer_email: email,
    lookup_key: lookupKey,
    product_label: label,
    amount_total_cents: session.amount_total ?? null,
    tax_cents: session.total_details?.amount_tax ?? null,
    currency: session.currency ?? null,
    quantity: 1,
    payment_status: session.payment_status ?? null,
    status: "delivered",
    is_preorder: false,
    raw: session,
  }, { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true })

  if (error) {
    throw new Error(`digital order upsert failed for session ${session.id}: ${error.message}`)
  }
  console.log(`Recorded digital sale: ${label} ${session.amount_total ?? "?"} ${session.currency ?? ""} session=${session.id}`)
}

// ---------- Back to Eden PDF (2026-09-25) ----------
//
// 1. Record the sale (orders, status delivered, idempotent on the session).
// 2. Write the book_downloads row with a fresh token (idempotent on the session;
//    a redelivered event keeps the first token, so the link the buyer already has
//    keeps working).
// 3. Email the link unless it has already gone. A send failure is recorded on the
//    row and thrown, so Stripe redelivers and the send is tried again. The buyer
//    is never stuck meanwhile: the thank-you page serves the same download by
//    session id.
async function handleBookDigitalPurchase(session: Stripe.Checkout.Session, sku: string) {
  const book = bookDigitalBySku(sku)
  if (!book) {
    console.error(`[${session.id}] book_digital_sku '${sku}' is not a Back to Eden PDF; nothing delivered`)
    return
  }
  if (session.payment_status !== "paid") {
    console.warn(`[${session.id}] book PDF session completed with payment_status=${session.payment_status}; NOT delivered yet`)
    return
  }
  const email = (session.customer_details?.email ?? session.customer_email ?? "").toLowerCase().trim() || null
  const name = (session.customer_details?.name ?? "").trim() || null

  await recordDigitalOrder(await withPaymentCard(session), book.sku, email)
  await syncPurchaseProperties(email, session.id)

  const { data: order } = await adminClient
    .from("orders")
    .select("id, order_number, created_at, amount_total_cents, tax_cents, raw")
    .eq("stripe_checkout_session_id", session.id)
    .maybeSingle()

  const { error: insErr } = await adminClient.from("book_downloads").upsert({
    stripe_checkout_session_id: session.id,
    order_id: order?.id ?? null,
    sku: book.sku,
    email,
    purchaser_name: name,
    download_token: newDownloadToken(),
  }, { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true })
  if (insErr) throw new Error(`book_downloads insert failed for ${session.id}: ${insErr.message}`)

  const { data: dl, error: dlErr } = await adminClient
    .from("book_downloads")
    .select("id, download_token, email_sent_at, email_attempts")
    .eq("stripe_checkout_session_id", session.id)
    .single()
  if (dlErr || !dl) throw new Error(`book_downloads re-read failed for ${session.id}: ${dlErr?.message ?? "no row"}`)
  if (dl.email_sent_at) {
    console.log(`[${session.id}] book download email already sent; nothing to do`)
    return
  }
  if (!email) {
    console.error(`[${session.id}] book PDF bought with no email on the session; download is on the thank-you page only`)
    return
  }

  let receipt = null
  try {
    receipt = order ? bookDigitalReceipt(order, book.sku) : null
  } catch (err) {
    console.warn(`[${session.id}] book receipt not built: ${err instanceof Error ? err.message : String(err)}`)
  }
  try {
    // D2 (2026-11-10): keyed on the row and its failure count, so a redelivery after a
    // send whose email_sent_at write was lost returns the first send, not a second copy.
    const id = await sendBookDeliveryEmail({
      firstName: name ? name.split(/\s+/)[0] : null,
      email,
      book,
      downloadToken: dl.download_token,
      receipt,
    }, deliveryIdempotencyKey("book-delivery", dl.id, dl.email_attempts ?? 0))
    await adminClient.from("book_downloads").update({
      email_sent_at: new Date().toISOString(),
      email_attempts: (dl.email_attempts ?? 0) + 1,
      last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", dl.id)
    console.log(`[${session.id}] ${book.sku} delivered; download email queued with Resend id=${id ?? "(none)"}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await adminClient.from("book_downloads").update({
      email_attempts: (dl.email_attempts ?? 0) + 1,
      last_error: message.slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq("id", dl.id)
    throw new Error(`book download email failed for ${session.id}: ${message}`)
  }
}

// ---------- Starter Unit ----------

/**
 * Resolve a print-shop session's cart lines, most-authoritative source first:
 *   1. Stripe line_items expansion, mapped back to SKUs through
 *      products.stripe_retail_price_id (the print shop sells at retail only),
 *      or (2026-09-26) the Price's lookup key (Back to Eden, the both-bands
 *      bundle), or, for a volume-tier line (inline price_data on the same Stripe
 *      product), the product of a line already matched. See mergePrintLines.
 *   2. metadata.print_cart (JSON stamped by create-checkout).
 *   3. metadata.print_sku alone as a single qty-1 line.
 */
async function resolvePrintLineItems(
  session: Stripe.Checkout.Session,
  printSku: string,
): Promise<ResolvedLineItem[]> {
  try {
    const expanded = await stripe.checkout.sessions.retrieve(session.id, { expand: ["line_items.data.price"] })
    const lines = expanded.line_items?.data ?? []
    const { data: products, error } = await adminClient
      .from("products").select("sku, stripe_retail_price_id, stripe_lookup_key").eq("fulfillment", "lulu")
    if (error) throw error
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = mergePrintLines(lines as any[], (products ?? []) as PrintProductKeys[])
    if (items) return items
    console.warn(`print session ${session.id}: could not resolve every expanded line; falling back to metadata`)
  } catch (err) {
    console.warn(`print session ${session.id}: line_items expansion failed (${err instanceof Error ? err.message : String(err)}); falling back to metadata`)
  }

  const rawCart = session.metadata?.print_cart
  if (typeof rawCart === "string" && rawCart) {
    try {
      const parsed = JSON.parse(rawCart)
      if (Array.isArray(parsed)) {
        const items = parsed
          .filter((c) => typeof c?.sku === "string" && Number.isInteger(c?.qty) && c.qty > 0)
          .map((c) => ({ sku: c.sku as string, isFounding: false, quantity: c.qty as number }))
        if (items.length > 0) return items
      }
    } catch {
      // fall through
    }
  }
  return [{ sku: printSku, isFounding: false, quantity: 1 }]
}

/** Keep a best-effort background promise alive past the Response on Supabase Edge Runtime; plain fire-and-forget elsewhere. */
function runInBackground(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(p)
  else void p
}

/** Fire-and-forget nudge to lulu-submit. Never throws; the cron drain is the backstop. */
async function kickLuluSubmit(orderId: string): Promise<void> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/lulu-submit`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: orderId }),
    })
    if (!res.ok) console.warn(`[order ${orderId}] lulu-submit kick returned ${res.status}; cron will pick it up`)
  } catch (err) {
    console.warn(`[order ${orderId}] lulu-submit kick failed; cron will pick it up: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * Eden's Table Starter Unit (either band): record the sale, issue the credit
 * (printed sets, and the Sprouts kit; founder decision 2026-11-22), and queue
 * delivery.
 *
 * ORDER OF OPERATIONS IS DELIBERATE, and it is the same lesson the Deep-Dive
 * Guide branch above learned the hard way:
 *
 *   1. RECORD THE SALE first, always, before anything that can bail out. A buyer
 *      whose delivery fails must still exist in the ledger.
 *   2. ISSUE THE CREDIT. Idempotent on the session id, so a Stripe retry returns
 *      the same code rather than minting a second one.
 *   3. QUEUE the delivery and return. The actual work (stamping ~20MB of PDFs and
 *      sending) happens in starter-fulfill, because doing it inline risks the
 *      webhook timing out, and a timed-out webhook is retried, which means
 *      re-doing work that already half-happened.
 *
 * Step 2 (the credit) is best-effort with respect to the HTTP response: a
 * failure is logged and the delivery goes without a code. Step 3 is NOT: if the
 * starter_deliveries row cannot be written, nothing exists for the starter-fulfill
 * drain to pick up, so the buyer would never get the files. That failure throws,
 * the request 500s, and Stripe redelivers the event; the three unique constraints
 * below make the redelivery repeat nothing that already happened (audit
 * 2026-11-06, A3). Once the row exists, the drain owns delivery and its retries.
 *
 * IDEMPOTENCY, end to end: `orders` is unique on stripe_checkout_session_id,
 * `starter_credits` is unique on stripe_checkout_session_id, and
 * `starter_deliveries` is unique on stripe_checkout_session_id. A duplicate
 * delivery of this event therefore records nothing new, issues no second code,
 * and queues no second email. That is the acceptance criterion, enforced by three
 * database constraints rather than by hoping this function runs once.
 */
// ---------- Fearfully & Wonderfully Wired (W6, 2026-11-19) ----------
//
// 1. Record the sale (orders, idempotent on the session; lookup_key wired_<product>).
// 2. wired_grant_purchase: wired_buyers row, wired_unlocks + unlocked_via for every covered
//    child, and the durable PDF job(s), in ONE transaction, idempotent on the order.
//    A failure THROWS so Stripe redelivers (step 1 is a no-op the second time).
// The PDF drain is W7. No Resend contact is created for a wired buyer (answer 7), so this
// path deliberately skips syncPurchaseProperties.
async function handleWiredPurchase(session: Stripe.Checkout.Session, email: string | null): Promise<void> {
  const sid = session.id
  if (session.payment_status === "unpaid") {
    console.warn(`[${sid}] wired cart completed with payment_status=unpaid; not granting`)
    return
  }
  const product = (session.metadata?.wired_product as string | undefined) ?? ""
  const pendingId = (session.metadata?.wired_pending_id as string | undefined) ?? ""
  const orderKey = product ? `wired_${product}` : WIRED_CART_KEY
  await recordDigitalOrder(await withPaymentCard(session), orderKey, email)
  const { data: orderRow } = await adminClient
    .from("orders").select("id").eq("stripe_checkout_session_id", sid).maybeSingle()
  const orderId = orderRow?.id ?? null

  const alert = (why: string) => notifyFounder(
    "Wired quiz purchase needs a look",
    [
      "A Fearfully & Wonderfully Wired purchase went through, but the unlock step reported a problem.",
      "",
      `Buyer: ${email ?? "(no email)"}`,
      `Stripe session: ${sid}`,
      `What happened: ${why}`,
      "",
      "The payment and order are recorded. Ask Claude (Lane 2) to check this purchase.",
    ].join("\n"),
  )

  if (!orderId || !pendingId || !email) {
    const why = !orderId ? "no orders row after recording" : !pendingId ? "no wired_pending_id in the session metadata" : "no buyer email"
    console.error(`[${sid}] wired purchase cannot be granted: ${why}`)
    await alert(why)
    return
  }
  const unlockAs = product === "blueprint" ? "blueprint" : "family_map"
  const { data, error } = await adminClient.rpc("wired_grant_purchase", {
    p_pending_id: pendingId,
    p_order_id: orderId,
    p_email: email,
    p_name: session.customer_details?.name ?? null,
    p_amount_cents: session.amount_total ?? 0,
    p_customer: typeof session.customer === "string" ? session.customer : session.customer?.id ?? null,
    p_unlock_as: unlockAs,
  })
  if (error) throw new Error(`wired_grant_purchase failed for session ${sid}: ${error.message}`)
  console.log(`[${sid}] wired grant: ${JSON.stringify(data)}`)
  const out = (data ?? {}) as Record<string, unknown>
  // W7: build + email the PDF now (fire-and-forget); the 5-minute cron is the safety net.
  if (out.status === "ok") runInBackground(kickWiredPdf(sid))
  if (out.status !== "ok") {
    await alert(`grant status ${String(out.status)}`)
  } else if (out.upgrade_verified === false) {
    await alert("the $28 upgrade was paid but no same-year Blueprint was found; the Family Map was granted anyway")
  } else if (Number(out.missing_children ?? 0) > 0) {
    await alert(`${out.missing_children} child(ren) on the order were removed before payment and were not unlocked`)
  }
}

// ---------- Eden's Table Online Year (OY3, 2026-11-25) ----------

/**
 * The paying charge for the Online Year grant: the card's issuing country (the out-of-area flag)
 * and whether it is already disputed (a dispute can arrive before the order exists). Best effort:
 * a failure or a non-card payment reads as { cardCountry: null, disputed: false }.
 */
async function paymentChargeFacts(session: Stripe.Checkout.Session): Promise<{ cardCountry: string | null; disputed: boolean }> {
  const none = { cardCountry: null, disputed: false }
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null
  if (!pi) return none
  try {
    const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] })
    const charge = intent.latest_charge
    if (!charge || typeof charge !== "object") return none
    return { cardCountry: charge.payment_method_details?.card?.country ?? null, disputed: charge.disputed === true }
  } catch (err) {
    console.warn(`[${session.id}] charge lookup failed; no country flag or dispute check from it: ${err instanceof Error ? err.message : String(err)}`)
    return none
  }
}

function onlineYearGrantDeps(session: Stripe.Checkout.Session, email: string | null): OnlineYearGrantDeps {
  return {
    db: adminClient,
    recordOrder: async (lookupKey, label) => recordDigitalOrder(await withPaymentCard(session), lookupKey, email, label),
    chargeFacts: () => paymentChargeFacts(session),
    notifyFounder,
    afterOrder: async (orderId) => {
      // Both never throw. The credit line is a no-op until the Online Year credit coupons exist.
      await recordCreditRedemption(session, orderId)
      await syncPurchaseProperties(email, session.id)
    },
    test: E2E_MODE,
  }
}

function onlineYearCloseDeps(): OnlineYearCloseDeps {
  return { db: adminClient, notifyFounder, test: E2E_MODE }
}

async function handleStarterUnitPurchase(
  session: Stripe.Checkout.Session,
  email: string | null,
  band: StarterBand,
): Promise<void> {
  const sid = session.id
  const isSprouts = band === "sprouts"

  // Async payment methods fire checkout.session.completed before money moves.
  if (session.payment_status !== "paid") {
    console.warn(`[${sid}] starter unit completed with payment_status=${session.payment_status}; not fulfilling`)
    return
  }
  if (!email) {
    // Nothing to deliver to. The sale is still recorded below so it is visible.
    console.error(`[${sid}] starter unit purchase carries NO email; recording the sale, cannot deliver`)
  }

  // 1. The sale.
  await recordDigitalOrder(await withPaymentCard(session), STARTER_BANDS[band].lookupKey, email)
  await syncPurchaseProperties(email, sid)
  const { data: orderRow } = await adminClient
    .from("orders").select("id").eq("stripe_checkout_session_id", sid).maybeSingle()
  const orderId = orderRow?.id ?? null

  if (!email) return

  const stripeCustomerId =
    typeof session.customer === "string" ? session.customer : session.customer?.id ?? null
  const purchaserName = session.customer_details?.name ?? null

  // 2. The credit. FOUNDER DECISION 2026-11-22: a family-paid Starter of EITHER
  // band earns one $39 credit on its band's printed-set coupon (starter-config.ts
  // STARTER_BANDS[band].credit). This path is the ONLY place a credit is minted,
  // which is what keeps scholarship- and ESA-paid Starters (esa-fulfil, Laws
  // L-29) and gifted Starters (fpea-gift, starter-gift) credit-free.
  //
  // A missing coupon env var throws inside issueStarterCredit and lands in the
  // catch below, loudly, exactly as before; create-checkout refuses to sell a
  // band's Starter while its coupon env is unset (missingStarterEnv), so this is
  // the backstop, not the gate.
  let creditCode: string | null = null
  // A scholarship-program cart pays through this path too (2026-12-14), and earns none.
  if (starterBandHasCredit(band) && !isProgramCart(session.metadata)) try {
    if (!stripeCustomerId) {
      // The code is no longer bound to a Customer (2026-11-22), but the row records
      // the purchase's Customer (starter_credits.stripe_customer_id is NOT NULL).
      // create-checkout sets customer_creation="always" for every Starter, so
      // reaching here means something upstream changed.
      throw new Error("no Stripe Customer on the session; starter_credits needs one, refusing to issue")
    }
    if (!(await creditIssuanceOpen(adminClient))) {
      console.log(`[${sid}] credit issuance is closed under the current policy; no code issued`)
    } else {
      const issued = await issueStarterCreditForBand(adminClient, stripe, band, {
        sessionId: sid,
        orderId,
        email,
        purchaserName,
        stripeCustomerId,
      })
      creditCode = issued?.code ?? null
    }
  } catch (err) {
    console.error(
      `[${sid}] starter credit issuance FAILED (sale is recorded, delivery will go without a code): ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }

  // 3. The delivery work item.
  try {
    const { error } = await adminClient.from("starter_deliveries").insert({
      stripe_checkout_session_id: sid,
      order_id: orderId,
      email,
      purchaser_name: purchaserName,
      status: "pending",
      // 32 hex chars of CSPRNG. This is the durable re-request key, so it has to
      // be unguessable in the same way the /partner-sample ?k= secret is.
      download_token: crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, ""),
      // Sprouts leaves `band` to the column default ('sprouts'), so it works even
      // before the band migration. Any other band writes it and so needs that
      // migration: without it this insert fails loudly (logged below, sale kept)
      // rather than queueing a Seedlings buyer for Sprouts files.
      ...(isSprouts ? {} : { band }),
    })
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code !== "23505") throw error
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code === "23505") {
      console.log(`[${sid}] delivery already queued (duplicate webhook delivery); not queueing again`)
      return
    }
  } catch (err) {
    // No row means nothing for starter-fulfill to deliver, ever. Fail the request so
    // Stripe redelivers; the outer catch logs it to Sentry (audit 2026-11-06, A3).
    throw new Error(
      `[${sid}] starter delivery could not be queued: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }

  // Kick the fulfiller so delivery is near-immediate rather than waiting for the
  // next cron tick. Deliberately NOT awaited into the webhook's response path (the
  // fulfiller stamps PDFs, and waiting risks a webhook timeout and a Stripe retry)
  // and deliberately unable to throw. runInBackground keeps it alive past the
  // response with EdgeRuntime.waitUntil; the work item is durable and the cron
  // drain is still the backstop if the kick never lands.
  runInBackground(kickStarterFulfill(sid))
}

/**
 * Cancel the credit attached to a refunded Starter Unit purchase, either band.
 * The logic (and its tests) moved to _shared/starter-credit.ts on 2026-11-22,
 * unchanged: Stripe `active: false` first, then the row; an already-redeemed
 * credit is left alone. Throws on failure; the caller logs it for manual cleanup.
 */
async function cancelCreditForRefundedStarter(paymentIntentId: string): Promise<void> {
  await deactivateCreditForRefundedStarter(adminClient, stripe, paymentIntentId)
}

/**
 * Mark any Starter credit spent on this paid session as redeemed (2026-11-22).
 * Used by the print-shop and kit-preorder branches. Never throws: the order is
 * recorded and the buyer charged, so a failure here is a reporting gap that is
 * logged and sent to Sentry, never a reason to have Stripe retry the order.
 *
 * `orderId` undefined means "look it up", which only happens when the session
 * could carry a credit at all (our metadata, a discount, or an attached code).
 * Stripe's max_redemptions: 1 holds the single use whether or not this records it.
 */
async function recordCreditRedemption(session: Stripe.Checkout.Session, orderId: string | null | undefined): Promise<void> {
  // deno-lint-ignore no-explicit-any
  const s = session as any
  const mayCarryCredit = Boolean(s.metadata?.starter_credit_promo_id) ||
    Number(s.total_details?.amount_discount ?? 0) > 0 ||
    (Array.isArray(s.discounts) && s.discounts.length > 0)
  if (!mayCarryCredit) return
  try {
    let id = orderId ?? null
    if (orderId === undefined) {
      const { data } = await adminClient
        .from("orders").select("id").eq("stripe_checkout_session_id", session.id).maybeSingle()
      id = data?.id ?? null
    }
    const out = await recordStarterCreditRedemptions(adminClient, stripe, session, id)
    if (out.redeemed.length) {
      console.log(`[${session.id}] starter credit redeemed: ${out.redeemed.join(", ")}`)
    } else if (out.promotionCodeIds.length) {
      console.log(`[${session.id}] no new starter credit redemption among ${out.promotionCodeIds.join(", ")} (not a credit, or already recorded)`)
    }
    if (out.lookupError) {
      const message = `[${session.id}] discounted session could not be re-read for its promotion code; ` +
        `a Starter credit typed into Checkout may be unrecorded: ${out.lookupError}`
      console.error(message)
      await captureException(new Error(message), { function: "stripe-webhook", stage: "starter_credit_redemption", session_id: session.id })
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[${session.id}] starter credit redemption writeback failed: ${message}`)
    await captureException(err instanceof Error ? err : new Error(message), { function: "stripe-webhook", stage: "starter_credit_redemption", session_id: session.id })
  }
}

/**
 * Print-gift offer (FPEA 2027, Back-to-School Week 2027): queue the Starter Unit(s)
 * a printed set bought under the offer gifts, then kick starter-fulfill for each, the same rail and the same email a
 * bought Starter gets (the email says it was a gift and carries no receipt).
 *
 * NO CREDIT, by founder law: this path never calls issueStarterCreditForBand, never
 * writes starter_credits and never touches Stripe (see _shared/fpea-gift.ts).
 *
 * Never throws: the print order is recorded and its confirmation sent, and Stripe
 * retrying the event would only re-run work that is already done. A gift that could
 * not be queued is logged, sent to Sentry and emailed to the founder, inside the
 * 48-hour window, so the family is never left without what they were promised.
 */
async function giveOfferStarters(
  offer: SaleOffer,
  session: Stripe.Checkout.Session,
  skus: string[],
  orderId: string | null,
  orderNumber: string | null,
): Promise<void> {
  const sid = session.id
  try {
    const out = await queueOfferGiftStarters(adminClient, offer, {
      sessionId: sid,
      orderId,
      email: session.customer_details?.email ?? session.customer_email ?? null,
      purchaserName: session.customer_details?.name ?? null,
      skus,
    })
    for (const key of out.queued) runInBackground(kickStarterFulfill(key))
    console.log(
      `[${sid}] ${offer.id} gift Starter(s) ${out.bands.join("+") || "(none: no printed set)"}: ` +
        `queued ${out.queued.length}, already queued ${out.alreadyQueued.length}, failed ${out.errors.length}`,
    )
    if (out.errors.length) throw new Error(out.errors.join("; "))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[${sid}] ${offer.id} gift Starter could not be queued: ${message}`)
    await captureException(err instanceof Error ? err : new Error(message), { function: "stripe-webhook", stage: "fpea_gift_starter", offer: offer.id, session_id: sid })
    runInBackground(notifyFounder(
      `${offer.id === "fpea2027" ? "FPEA" : offer.name} gift Starter not queued for ${orderNumber ?? sid}`,
      `Order ${orderNumber ?? sid} was bought with ${offer.copy.withPhrase}, which gifts the Starter Unit ` +
        `download, but the gift could not be queued.\n\nError: ${message}\n\n` +
        `The printed order itself is recorded and going to print as normal. Please send the Starter by hand, ` +
        `or ask Claude to re-queue it.`,
    ))
  }
}

/** Fire-and-forget nudge to wired-pdf (W7). Never throws. */
async function kickWiredPdf(sessionId: string): Promise<void> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/wired-pdf`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
    if (!res.ok) console.warn(`[${sessionId}] wired-pdf kick returned ${res.status}; cron will pick it up`)
  } catch (err) {
    console.warn(`[${sessionId}] wired-pdf kick failed; cron will pick it up: ` + (err instanceof Error ? err.message : String(err)))
  }
}

/** Fire-and-forget nudge to starter-fulfill. Never throws. */
async function kickStarterFulfill(sessionId: string): Promise<void> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/starter-fulfill`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ session_id: sessionId }),
    })
    if (!res.ok) {
      console.warn(`[${sessionId}] starter-fulfill kick returned ${res.status}; cron will pick it up`)
    }
  } catch (err) {
    console.warn(
      `[${sessionId}] starter-fulfill kick failed; cron will pick it up: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }
}

// ---------- Founders Edition order recording (removed) ----------
// recordHomeschoolOrder and handleHomeschoolBundlePurchase (plus the
// HOMESCHOOL_PRODUCT_LABELS map) served only the retired Founders Edition
// checkout. Removed 2026-09-15; recoverable from git history.

// ---------- Payments ledger + subscription event log ----------

/**
 * Record a single Checkout purchase in the payments ledger. Covers every one-off:
 * guide, course, homeschool kit, and preorder.
 *
 * Best effort by design. The order row and the customer's product are what matter to
 * the buyer; a ledger write must never fail the webhook and trigger a Stripe retry that
 * re-runs fulfillment. Idempotent on stripe_event_id, so a retry from another cause is
 * still safe.
 */
async function recordOneOffPayment(event: Stripe.Event, session: Stripe.Checkout.Session) {
  try {
    const amount = session.amount_total ?? 0
    if (!amount) return
    // Async methods complete the session before money moves; the ledger must not
    // claim revenue that has not been collected. (Cards-only today; guards drift.)
    if (session.payment_status === "unpaid") return

    const lookupKey = (session.metadata?.lookup_key as string | undefined)
      ?? (session.metadata?.preorder_sku as string | undefined)
      ?? null
    const nickname = (session.metadata?.constitution_nickname as string | undefined) ?? null
    const description = lookupKey === "deep_dive_guide"
      ? `Deep-Dive Guide${nickname ? `: ${nickname}` : ""}`
      : (lookupKey ?? "One-off purchase")

    const { error } = await adminClient.from("payments").insert({
      stripe_event_id: event.id,
      stripe_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : null,
      stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id ?? null,
      customer_email: (session.customer_details?.email ?? session.customer_email ?? "").toLowerCase() || null,
      kind: "one_off",
      description,
      lookup_key: lookupKey,
      amount_cents: amount,
      currency: session.currency ?? "usd",
      status: "paid",
      occurred_at: new Date(event.created * 1000).toISOString(),
      raw: session,
    })
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code !== "23505") {
      console.error(`payments insert failed for session ${session.id}: ${error.message}`)
    }

    // The same sale, counted once (2026-10-28). A curriculum checkout turns on Stripe's
    // invoice_creation (_shared/receipt.ts), and that invoice fires invoice.paid a few
    // seconds BEFORE this event, so recordInvoicePayment wrote a second 'paid' row for
    // the same money: every Starter Unit and printed set was in the ledger twice. This
    // row is the record of the sale; the invoice row becomes 'duplicate', kept for the
    // audit trail and left out of every revenue total (they all sum status = 'paid').
    const invoiceId = typeof session.invoice === "string" ? session.invoice : session.invoice?.id ?? null
    if (invoiceId) {
      const { error: dupErr } = await adminClient.from("payments")
        .update({ status: "duplicate" })
        .eq("stripe_invoice_id", invoiceId)
        .eq("status", "paid")
        .is("stripe_subscription_id", null)
      if (dupErr) console.error(`marking invoice ${invoiceId} duplicate failed: ${dupErr.message}`)
    }
  } catch (err) {
    console.error("recordOneOffPayment failed (non-fatal):", err instanceof Error ? err.message : String(err))
  }
}

/** The fallback for thisRefundCents (recordRefund and notifyPartialRefund): newest first. */
async function newestRefundOnCharge(chargeId: string): Promise<Stripe.Refund | null> {
  const list = await stripe.refunds.list({ charge: chargeId, limit: 1 })
  return list.data[0] ?? null
}

/**
 * Record a refund in the payments ledger.
 *
 * This was missing, and it made the ledger assert something false. The `payments` table
 * shipped with a `refunded` status and the founder dashboard shipped a "Refunded" tile,
 * but NOTHING ever wrote that status: all three writers hardcode 'paid' or 'failed'. So
 * "Customer revenue" could never go down, and the Refunded tile read $0.00 permanently,
 * actively asserting there had been no refunds. charge.refunded updated `orders` and
 * stopped there.
 *
 * A refund is recorded as its OWN ROW rather than by mutating the original payment. Three
 * reasons:
 *   1. It is what actually happened. We received the money, then returned it. Both are
 *      real events with real dates, and overwriting the first erases the fact that a sale
 *      occurred at all.
 *   2. founder_payments computes net as paid minus refunded. Flipping the original row to
 *      'refunded' would subtract it twice and report NEGATIVE revenue on a clean refund.
 *   3. Partial refunds fall out for free: the paid row stays whole and the refund row
 *      carries only the amount returned.
 *
 * Each row carries THAT event's refund only (2026-10-15). charge.amount_refunded is the
 * charge's running total, and writing it on every event overstated a second partial
 * refund, or a partial followed by the rest. See _shared/refund-amount.ts.
 *
 * Idempotent on stripe_event_id, so Stripe's retries collide harmlessly.
 */
async function recordRefund(event: Stripe.Event, charge: Stripe.Charge) {
  try {
    if (!charge.amount_refunded) return
    const refunded = await thisRefundCents(charge, event.data.previous_attributes, newestRefundOnCharge)
    if (refunded == null) {
      // Recording the running total instead would be the old overstatement, so nothing is
      // written. Loud, because the ledger is now short this refund until it is added by hand.
      const msg = `refund amount unknown for charge ${charge.id} (event ${event.id}, ` +
        `amount_refunded=${charge.amount_refunded}); NO payments row written, add it by hand`
      console.error(msg)
      await captureException(new Error(msg), { function: "stripe-webhook", step: "recordRefund", charge: charge.id, event_id: event.id })
      return
    }

    const pi = typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : charge.payment_intent?.id ?? null

    // Inherit kind/description/lookup_key from the payment being refunded so the refund
    // row groups with it in revenue reporting. Absent for a charge that predates the
    // ledger, which is fine: the refund is still recorded, just less richly labelled.
    let original: Ga4RefundOriginal | null = null
    if (pi) {
      const { data } = await adminClient
        .from("payments")
        .select("kind, description, lookup_key, customer_email, user_id, currency, is_internal, occurred_at, ga4_status, ga4_transaction_id, raw_id:raw->>id, raw_object:raw->>object, md:raw->metadata")
        .eq("stripe_payment_intent_id", pi)
        .eq("status", "paid")
        .maybeSingle()
      original = (data as Ga4RefundOriginal | null) ?? null
    }

    const isPartial = !charge.refunded
    const { data: row, error } = await adminClient.from("payments").insert({
      stripe_event_id: event.id,
      stripe_payment_intent_id: pi,
      stripe_charge_id: charge.id,
      stripe_customer_id: typeof charge.customer === "string" ? charge.customer : charge.customer?.id ?? null,
      user_id: original?.user_id ?? null,
      customer_email: (original?.customer_email ?? charge.billing_details?.email ?? "").toLowerCase() || null,
      kind: original?.kind ?? "one_off",
      description: `${isPartial ? "Partial refund" : "Refund"}${original?.description ? `: ${original.description}` : ""}`,
      lookup_key: original?.lookup_key ?? null,
      amount_cents: refunded,
      currency: charge.currency ?? original?.currency ?? "usd",
      status: "refunded",
      occurred_at: new Date(event.created * 1000).toISOString(),
      raw: charge,
    }).select("id, is_internal").maybeSingle()
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code !== "23505") {
      console.error(`refund insert failed for charge ${charge.id}: ${error.message}`)
      return
    }
    console.log(
      `payments: recorded ${isPartial ? "partial " : ""}refund of ${refunded} (charge=${charge.id})`,
    )
    // A retry that hit the unique key returns no row: it was reported the first time.
    if (row) await reportRefundToGa4(event, row, original, refunded, charge.currency ?? original?.currency ?? "usd")
  } catch (err) {
    console.error("recordRefund failed (non-fatal):", err instanceof Error ? err.message : String(err))
    await captureException(err, { function: "stripe-webhook", step: "recordRefund", charge: charge.id, event_id: event.id })
  }
}


/**
 * The partial-refund email (2026-10-15). THIS refund's amount, not the running total,
 * worked out the same way as the ledger row (thisRefundCents, _shared/refund-amount.ts).
 * message_log keys it on the event id, so a Stripe retry is a
 * no-op. Test and internal orders are skipped, like the Founding Family notes.
 */
async function notifyPartialRefund(event: Stripe.Event, charge: Stripe.Charge) {
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id ?? null
  if (!pi) return
  const order = await getOrderByPaymentIntent(adminClient, pi)
  if (!order) {
    console.log(`partial refund email: no order for pi=${pi}; nothing sent`)
    return
  }
  // deno-lint-ignore no-explicit-any
  if ((order.raw as any)?.metadata?.e2e_test) return
  const { data: internal } = await adminClient.from("payments").select("id")
    .eq("stripe_payment_intent_id", pi).eq("is_internal", true).limit(1)
  if (internal && internal.length > 0) return

  const cents = await thisRefundCents(charge, event.data.previous_attributes, newestRefundOnCharge)
  if (cents == null) {
    console.warn(`partial refund email: could not work out the refund amount (charge=${charge.id}); nothing sent`)
    return
  }
  const outcome = await sendPartialRefundEmail(adminClient, order, cents, event.id)
  console.log(`partial refund email ${outcome} (order=${order.order_number ?? order.id}, ${cents} cents, event=${event.id})`)
}


/**
 * Append the raw event to subscription_events.
 *
 * That table has existed with the right columns since early on and had ZERO rows:
 * it was built and never wired. Without it, a tier change is unexplainable after the
 * fact, because profiles only ever shows the latest state.
 *
 * Best effort. An audit-log failure must never fail the webhook and make Stripe retry
 * a subscription reconcile that already succeeded.
 */
async function logSubscriptionEvent(event: Stripe.Event, subscription: Stripe.Subscription) {
  try {
    const userId = await resolveSupabaseUserId(subscription)
    const { error } = await adminClient.from("subscription_events").insert({
      user_id: userId,
      stripe_event_id: event.id,
      stripe_event_type: event.type,
      payload: event as unknown as Record<string, unknown>,
      received_at: new Date(event.created * 1000).toISOString(),
    })
    if (error) console.error(`subscription_events insert failed for ${event.id}: ${error.message}`)
  } catch (err) {
    console.error("logSubscriptionEvent failed (non-fatal):", err instanceof Error ? err.message : String(err))
  }
}

/**
 * Record an invoice payment in the payments ledger.
 *
 * This is the row that makes revenue countable: amount, currency, billing period, and
 * the subscription it belongs to. Idempotent twice over, because Stripe retries and a
 * backfill may cover the same invoice:
 *   - UNIQUE(stripe_event_id)
 *   - partial UNIQUE(stripe_invoice_id) WHERE status='paid'
 *
 * Throws on a genuine DB error so Stripe retries. A duplicate is not an error.
 */
async function recordInvoicePayment(event: Stripe.Event, status: "paid" | "failed") {
  // deno-lint-ignore no-explicit-any
  const inv = event.data.object as any

  const amount = status === "paid"
    ? (inv.amount_paid ?? inv.amount_due ?? 0)
    : (inv.amount_due ?? 0)

  // A $0 invoice (100% coupon, trial conversion) is a real state change but not money.
  if (status === "paid" && !amount) {
    console.log(`invoice ${inv.id} paid for 0; not recording a payment row`)
    return
  }

  const line = inv.lines?.data?.[0]
  // Webhook events arrive in the endpoint's API version. From 2025 Stripe moved the
  // subscription off the invoice into parent.subscription_details, which is where every
  // invoice since August carries it: without this the Root renewal of 2026-10-20 was
  // ledgered with no subscription at all.
  const subscriptionId: string | null = typeof inv.subscription === "string"
    ? inv.subscription
    : inv.subscription?.id ?? inv.parent?.subscription_details?.subscription ??
      line?.subscription ?? line?.parent?.subscription_item_details?.subscription ?? null
  const subscriptionMetadata = inv.subscription_details?.metadata ?? inv.parent?.subscription_details?.metadata ?? null

  // An invoice with no subscription is the receipt Checkout's invoice_creation makes
  // for a curriculum purchase. The checkout.session row already holds that money, so
  // when it is there first this invoice is not written at all; when the invoice comes
  // first (the usual order), recordOneOffPayment marks this row 'duplicate'.
  if (!subscriptionId && status === "paid" && inv.id) {
    const { data: twin } = await adminClient.from("payments").select("id")
      .eq("raw->>object", "checkout.session").eq("raw->>invoice", inv.id).limit(1)
    if (twin && twin.length > 0) {
      console.log(`invoice ${inv.id} belongs to a checkout already in the ledger; not recorded twice`)
      return
    }
  }

  const lookupKey = line?.price?.lookup_key ?? null
  const tier = tierFromLookupKey(lookupKey)

  const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id ?? null
  let userId: string | null = null
  if (customerId) {
    const { data } = await adminClient.from("profiles").select("user_id")
      .eq("stripe_customer_id", customerId).maybeSingle()
    userId = data?.user_id ?? null
  }

  const period = line?.period ?? null

  const { data: row, error } = await adminClient.from("payments").insert({
    stripe_event_id: event.id,
    stripe_invoice_id: inv.id ?? null,
    stripe_payment_intent_id: typeof inv.payment_intent === "string" ? inv.payment_intent : null,
    stripe_charge_id: typeof inv.charge === "string" ? inv.charge : null,
    stripe_customer_id: customerId,
    stripe_subscription_id: subscriptionId,
    user_id: userId,
    customer_email: (inv.customer_email ?? "").toLowerCase() || null,
    kind: "subscription",
    description: tier !== "free" ? `${tier} subscription` : (line?.description ?? "Subscription"),
    lookup_key: lookupKey,
    amount_cents: amount,
    currency: inv.currency ?? "usd",
    status,
    period_start: period?.start ? new Date(period.start * 1000).toISOString() : null,
    period_end: period?.end ? new Date(period.end * 1000).toISOString() : null,
    occurred_at: new Date((inv.status_transitions?.paid_at ?? inv.created ?? event.created) * 1000).toISOString(),
    raw: inv,
  }).select("id, is_internal").maybeSingle()

  // 23505 = already recorded by a retry or the backfill. Expected, not a failure.
  // deno-lint-ignore no-explicit-any
  if (error && (error as any).code !== "23505") {
    throw new Error(`payments insert failed for invoice ${inv.id}: ${error.message}`)
  }

  // A subscription payment (the first month or a renewal) to Google Analytics. Never
  // throws, so it cannot make Stripe retry a payment that is already recorded.
  if (row && status === "paid") {
    await reportInvoiceToGa4(event, inv, row, { subscriptionId, subscriptionMetadata, amount, lookupKey })
  }

  // Subscriber attribution: create-checkout puts the attr_* keys in
  // subscription_data.metadata, which Stripe copies onto every invoice of that
  // subscription as subscription_details.metadata. Renewals therefore carry the
  // subscriber's ORIGINAL first touch (kind='subscription' tells them apart), which is
  // what revenue-by-source needs. Absent on older API versions and older
  // subscriptions; best-effort either way.
  await stampPurchaseAttribution("payments", "stripe_event_id", event.id, subscriptionMetadata)

  console.log(
    `Recorded ${status} subscription payment: ${amount} ${inv.currency ?? "usd"} ` +
      `invoice=${inv.id} sub=${subscriptionId ?? "n/a"}`,
  )
}

// ---------- Google Analytics (GA4 Measurement Protocol) ----------
//
// Every paid checkout, subscription invoice and refund, reported from here
// (2026-10-28, founder: "Server, every sale"). The browser no longer sends
// "purchase". Each payments row gets the outcome in ga4_status, so GA4 purchase
// revenue for a month equals sum(paid) - sum(refunded) over rows with
// ga4_status = 'sent', and every other row names why it was not sent. Rules and
// payload shapes: _shared/ga4-mp.ts. None of this ever throws.

type Ga4RefundOriginal = {
  kind?: string; description?: string | null; lookup_key?: string | null
  customer_email?: string | null; user_id?: string | null; currency?: string | null
  is_internal?: boolean | null; occurred_at?: string | null
  ga4_status?: string | null; ga4_transaction_id?: string | null
  raw_id?: string | null; raw_object?: string | null; md?: Record<string, unknown> | null
}

async function writeGa4Outcome(rowId: string, status: Ga4Status, transactionId: string | null) {
  const { error } = await adminClient.from("payments").update({
    ga4_status: status,
    ga4_transaction_id: transactionId,
    ga4_sent_at: status === "sent" ? new Date().toISOString() : null,
  }).eq("id", rowId)
  if (error) console.error(`ga4: writing ${status} on payment ${rowId} failed: ${error.message}`)
}

/** The order's lines as GA items: feed sku, name, unit price, quantity. */
async function ga4ItemsForSession(session: Stripe.Checkout.Session, amountCents: number): Promise<Ga4Item[]> {
  const md = session.metadata ?? {}
  const fallbackId = md.lookup_key ?? md.book_digital_sku ?? md.print_sku ?? md.preorder_sku ?? "one_off"
  const single = (id: string, name: string): Ga4Item[] => [{ item_id: id, item_name: name, price: centsToValue(amountCents), quantity: 1 }]
  try {
    const { data: o } = await adminClient.from("orders").select("id, lookup_key, product_label")
      .eq("stripe_checkout_session_id", session.id).maybeSingle()
    if (!o) return single(fallbackId, fallbackId)
    const { data: lines } = await adminClient.from("order_items")
      .select("quantity, unit_price_cents, product:products(name, sku)").eq("order_id", o.id)
    // deno-lint-ignore no-explicit-any
    const items = ((lines ?? []) as any[]).filter((l) => (l.quantity ?? 0) > 0).map((l) => ({
      item_id: l.product?.sku ?? o.lookup_key ?? fallbackId,
      item_name: l.product?.name ?? o.product_label ?? fallbackId,
      price: centsToValue(l.unit_price_cents ?? 0),
      quantity: l.quantity,
    }))
    return items.length ? items : single(o.lookup_key ?? fallbackId, o.product_label ?? fallbackId)
  } catch {
    return single(fallbackId, fallbackId)
  }
}

async function reportCheckoutToGa4(event: Stripe.Event, session: Stripe.Checkout.Session) {
  try {
    const { data: row } = await adminClient.from("payments")
      .select("id, amount_cents, currency, is_internal, ga4_status")
      .eq("stripe_event_id", event.id).maybeSingle()
    // No row: $0 or unpaid (recordOneOffPayment wrote nothing). A status: done already.
    if (!row || row.ga4_status) return
    const visitor = ga4VisitorFromMetadata(session.metadata)
    const ref = await checkoutRef(session.id)
    const skip = decideGa4({
      livemode: event.livemode,
      e2e: E2E_MODE || isE2eMetadata(session.metadata),
      isInternal: !!row.is_internal,
      consent: visitor.consent,
      hasSecret: !!GA4_MP_API_SECRET,
    })
    if (skip || !ref) return await writeGa4Outcome(row.id, skip ?? "failed", ref)
    const payload = buildPurchase({
      clientId: visitor.clientId ?? fallbackClientId(ref, event.created),
      sessionId: visitor.sessionId,
      transactionId: ref,
      valueCents: row.amount_cents,
      currency: row.currency,
      taxCents: session.total_details?.amount_tax ?? 0,
      shippingCents: session.total_details?.amount_shipping ?? 0,
      items: await ga4ItemsForSession(session, row.amount_cents),
      epochSeconds: event.created,
    })
    const res = await sendGa4(payload, GA4_MP_API_SECRET)
    if (!res.ok) console.error(`ga4: purchase for session ref ${ref} answered ${res.status}`)
    await writeGa4Outcome(row.id, res.ok ? "sent" : "failed", ref)
  } catch (err) {
    console.error("reportCheckoutToGa4 failed (non-fatal):", err instanceof Error ? err.message : String(err))
  }
}

async function reportInvoiceToGa4(
  event: Stripe.Event,
  // deno-lint-ignore no-explicit-any
  inv: any,
  row: { id: string; is_internal: boolean | null },
  f: { subscriptionId: string | null; subscriptionMetadata: Record<string, unknown> | null; amount: number; lookupKey: string | null },
) {
  try {
    const txid: string | null = inv.id ?? null
    // A curriculum receipt (no subscription): its checkout row reports the sale.
    if (!f.subscriptionId || !txid) return await writeGa4Outcome(row.id, "skipped_not_subscription", null)
    const visitor = ga4VisitorFromMetadata(f.subscriptionMetadata)
    const skip = decideGa4({
      livemode: event.livemode,
      e2e: E2E_MODE,
      isInternal: !!row.is_internal,
      consent: visitor.consent,
      hasSecret: !!GA4_MP_API_SECRET,
    })
    if (skip) return await writeGa4Outcome(row.id, skip, txid)
    const line = inv.lines?.data?.[0]
    const payload = buildPurchase({
      clientId: visitor.clientId ?? fallbackClientId(f.subscriptionId, inv.created ?? event.created),
      // Only the first invoice belongs to the checkout visit; a renewal has no visit.
      sessionId: inv.billing_reason === "subscription_create" ? visitor.sessionId : null,
      transactionId: txid,
      valueCents: f.amount,
      currency: inv.currency,
      taxCents: typeof inv.tax === "number" ? inv.tax : 0,
      items: [{
        item_id: f.lookupKey ?? line?.price?.id ?? "subscription",
        item_name: line?.description ?? "Subscription",
        price: centsToValue(f.amount),
        quantity: 1,
      }],
      epochSeconds: inv.status_transitions?.paid_at ?? event.created,
    })
    const res = await sendGa4(payload, GA4_MP_API_SECRET)
    if (!res.ok) console.error(`ga4: purchase for invoice ${txid} answered ${res.status}`)
    await writeGa4Outcome(row.id, res.ok ? "sent" : "failed", txid)
  } catch (err) {
    console.error("reportInvoiceToGa4 failed (non-fatal):", err instanceof Error ? err.message : String(err))
  }
}

/**
 * A refund, for the amount its ledger row records. It follows its sale: a sale that
 * was skipped (declined, internal, test) leaves its refund skipped for the same
 * reason, so the pair drops out of both sides of the monthly match together. A sale
 * from before 2026-10-28 has no ga4 fields; it is judged now the same way.
 */
async function reportRefundToGa4(
  event: Stripe.Event,
  row: { id: string; is_internal: boolean | null },
  original: Ga4RefundOriginal | null,
  refundedCents: number,
  currency: string,
) {
  try {
    if (!event.livemode || E2E_MODE) return await writeGa4Outcome(row.id, "skipped_test", null)
    // A subscription charge's refund carries no link back to its invoice in this API
    // version, so it cannot be matched to the transaction GA holds.
    if (!original) return await writeGa4Outcome(row.id, "skipped_unmatched", null)

    let txid = original.ga4_transaction_id ?? null
    const visitor = ga4VisitorFromMetadata(original.md)
    if (original.ga4_status && original.ga4_status !== "sent") {
      return await writeGa4Outcome(row.id, original.ga4_status as Ga4Status, txid)
    }
    if (!original.ga4_status) {
      if (original.raw_object !== "checkout.session" || !original.raw_id) {
        return await writeGa4Outcome(row.id, "skipped_unmatched", null)
      }
      txid = await checkoutRef(original.raw_id)
      const skip = decideGa4({
        livemode: true,
        e2e: isE2eMetadata(original.md),
        isInternal: !!original.is_internal,
        consent: visitor.consent,
        hasSecret: !!GA4_MP_API_SECRET,
      })
      if (skip) return await writeGa4Outcome(row.id, skip, txid)
    }
    if (!txid) return await writeGa4Outcome(row.id, "skipped_unmatched", null)
    if (!GA4_MP_API_SECRET) return await writeGa4Outcome(row.id, "skipped_no_secret", txid)

    const soldAt = original.occurred_at ? Math.floor(new Date(original.occurred_at).getTime() / 1000) : event.created
    const payload = buildRefund({
      clientId: visitor.clientId ?? fallbackClientId(txid, soldAt),
      transactionId: txid,
      valueCents: refundedCents,
      currency,
      epochSeconds: event.created,
    })
    const res = await sendGa4(payload, GA4_MP_API_SECRET)
    if (!res.ok) console.error(`ga4: refund for ${txid} answered ${res.status}`)
    await writeGa4Outcome(row.id, res.ok ? "sent" : "failed", txid)
  } catch (err) {
    console.error("reportRefundToGa4 failed (non-fatal):", err instanceof Error ? err.message : String(err))
  }
}

// ---------- Purchase attribution ----------

/**
 * Copy the attr_* Checkout metadata (first-touch UTMs, referrer, landing URL) onto
 * the row a purchase produced. See _shared/purchase-attribution.ts.
 *
 * A separate UPDATE rather than part of each insert, deliberately:
 *   - it NEVER throws and never fails the webhook. Attribution is reporting; the
 *     order, the email and the Lulu job are the product.
 *   - it tolerates the migration not being applied yet: PostgREST rejects the
 *     unknown columns, this logs it, and the order already exists untouched.
 *   - it touches none of the order writers (_shared/order-flow.ts), so the
 *     preorder / print / digital paths are byte-for-byte what they were.
 * No-op when the metadata carries no attribution (every pre-existing session).
 *
 * The last marked touch (attr_last_*, 2026-10-18) is a SECOND update of its own,
 * after the first-touch one, so a failure there (say its columns are missing)
 * cannot cost the first touch.
 */
async function stampPurchaseAttribution(
  table: "orders" | "payments",
  matchColumn: "stripe_checkout_session_id" | "stripe_event_id",
  matchValue: string,
  metadata: Record<string, unknown> | null | undefined,
): Promise<void> {
  try {
    const cols = attributionColumnsFromMetadata(metadata)
    if (cols) {
      const { error } = await adminClient.from(table).update(cols).eq(matchColumn, matchValue)
      if (error) {
        console.error(`purchase attribution not stamped on ${table} (${matchColumn}=${matchValue}): ${error.message}`)
      }
    }
  } catch (err) {
    console.error(
      `purchase attribution stamp failed on ${table} (${matchColumn}=${matchValue}), non-fatal: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }
  try {
    const last = lastTouchColumnsFromMetadata(metadata)
    if (!last) return
    const { error } = await adminClient.from(table).update(last).eq(matchColumn, matchValue)
    if (error) {
      console.error(`last-touch attribution not stamped on ${table} (${matchColumn}=${matchValue}): ${error.message}`)
    }
  } catch (err) {
    console.error(
      `last-touch attribution stamp failed on ${table} (${matchColumn}=${matchValue}), non-fatal: ` +
        (err instanceof Error ? err.message : String(err)),
    )
  }
}

// "How did you hear about us?" (2026-11-24, _shared/heard-about.ts). Writes the buyer's pick onto the order(s) this
// session created, only where none is stored yet (a Stripe retry never changes it). Skipped answers and anything
// unknown write nothing. Never throws, so it can never fail an order.
async function stampHeardAbout(session: Stripe.Checkout.Session): Promise<void> {
  try {
    const heardAbout = heardAboutFromSession(session)
    if (!heardAbout) return
    const { error } = await adminClient
      .from("orders")
      .update({ heard_about: heardAbout })
      .eq("stripe_checkout_session_id", session.id)
      .is("heard_about", null)
    if (error) console.error(`heard_about not stamped on orders (session ${session.id}): ${error.message}`)
  } catch (err) {
    console.error(`heard_about stamp failed (session ${session.id}), non-fatal: ` + (err instanceof Error ? err.message : String(err)))
  }
}

// ---------- Abandoned-checkout recovery (2026-09-28) ----------
//
// checkout.session.expired -> at most ONE friendly reminder with Stripe's recovery
// link, to a shopper who ticked Stripe's promotional-consent box. The rules live in
// _shared/checkout-recovery.ts (pure, tested); this is the I/O around them. Every
// decision, sent or skipped, is a row in public.checkout_recoveries.
//
// NEVER throws: an expired cart is not a sale, and nothing here may 500 the webhook
// or make Stripe retry. Any lookup failure SKIPS (fails closed) rather than sends.
async function recordCartRecovery(row: {
  session_id: string
  email: string | null
  status: "sent" | "skipped"
  reason: string | null
  recovery_url?: string | null
  items?: string | null
  resend_id?: string | null
}): Promise<void> {
  const { error } = await adminClient.from("checkout_recoveries").upsert(row, { onConflict: "session_id" })
  if (error) console.error(`[${row.session_id}] checkout_recoveries write failed: ${error.message}`)
}

async function cartRecoveryFacts(email: string, sessionCreated: number | null | undefined): Promise<RecoveryFacts> {
  const pattern = escapeLikePattern(email)
  // No created time on the payload would be odd; fall back to 24h, Stripe's default lifetime.
  const sinceIso = new Date(sessionCreated ? sessionCreated * 1000 : Date.now() - 24 * 3600 * 1000).toISOString()
  const cooldownIso = new Date(Date.now() - CART_RECOVERY_COOLDOWN_DAYS * 24 * 3600 * 1000).toISOString()

  const [orders, payments, sent, global, perList] = await Promise.all([
    // Rule 3: bought since this cart started. orders.customer_email is written
    // lower-cased by every order writer; ilike (wildcards escaped) also catches any
    // older mixed-case row.
    adminClient.from("orders").select("id").ilike("customer_email", pattern).gte("created_at", sinceIso).limit(1),
    adminClient.from("payments").select("id").ilike("customer_email", pattern).eq("status", "paid")
      .gte("occurred_at", sinceIso).limit(1),
    // Rule 4: one reminder per address per 30 days. A row still marked as sending
    // counts too, so two carts expiring together cannot both mail.
    adminClient.from("checkout_recoveries").select("session_id").eq("email", email)
      .or(`status.eq.sent,reason.eq.${CART_RECOVERY_SENDING}`).gte("created_at", cooldownIso).limit(1),
    // Rule 5a: GLOBAL suppression, the same column list-announce and podcast-announce
    // honour. waitlist_signups.unsubscribed_at carries Resend unsubscribes, hard
    // bounces and spam complaints (resend-webhook -> waitlist_apply_resend_event),
    // on ANY funnel row for the address.
    adminClient.from("waitlist_signups").select("email").ilike("email", pattern).not("unsubscribed_at", "is", null).limit(1),
    // Rule 5b: the per-list one-click opt-out for these reminders.
    adminClient.from("email_list_unsubscribes").select("email").eq("email", email).eq("list", "cart").limit(1),
  ])
  const checks: Array<[string, { error: { message: string } | null }]> = [
    ["orders", orders], ["payments", payments], ["checkout_recoveries", sent],
    ["waitlist_signups", global], ["email_list_unsubscribes", perList],
  ]
  for (const [name, r] of checks) {
    if (r.error) throw new Error(`${name} lookup failed: ${r.error.message}`)
  }
  return {
    alreadyPurchased: (orders.data?.length ?? 0) > 0 || (payments.data?.length ?? 0) > 0,
    recentlySent: (sent.data?.length ?? 0) > 0,
    globallySuppressed: (global.data?.length ?? 0) > 0,
    listUnsubscribed: (perList.data?.length ?? 0) > 0,
  }
}

async function handleCheckoutSessionExpired(session: Stripe.Checkout.Session): Promise<void> {
  const sid = session.id
  try {
    // The E2E twin never receives this event (it ignores everything but completed
    // and refunded), so this is a second lock on the same door.
    if (E2E_MODE) {
      console.log(`[${sid}] E2E mode: cart recovery skipped`)
      return
    }
    // The Wired quiz cart has its own reminder: 24 h after the checkout started, 50/50 holdout.
    if ((session.metadata as Record<string, unknown> | null)?.lookup_key === "wired_cart") {
      await handleWiredCartExpired(session)
      return
    }
    // deno-lint-ignore no-explicit-any
    const pre = precheckExpiredSession(session as any)
    if (!pre.ok) {
      await recordCartRecovery({ session_id: sid, email: pre.email, status: "skipped", reason: pre.reason, recovery_url: pre.recoveryUrl })
      console.log(`[${sid}] cart recovery skipped: ${pre.reason}`)
      return
    }

    let facts: RecoveryFacts
    try {
      facts = await cartRecoveryFacts(pre.email, session.created)
    } catch (err) {
      const reason = `lookup_failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500)
      await recordCartRecovery({ session_id: sid, email: pre.email, status: "skipped", reason, recovery_url: pre.recoveryUrl })
      console.error(`[${sid}] cart recovery skipped, ${reason}`)
      return
    }
    const skip = decideCartRecovery(facts)
    if (skip) {
      await recordCartRecovery({ session_id: sid, email: pre.email, status: "skipped", reason: skip, recovery_url: pre.recoveryUrl })
      console.log(`[${sid}] cart recovery skipped: ${skip}`)
      return
    }

    // Item names, best-effort: without them the email simply omits the item lines.
    let items: string[] = []
    try {
      const li = await stripe.checkout.sessions.listLineItems(sid, { limit: 10 })
      items = recoveryItemNames(li.data)
    } catch (err) {
      console.warn(`[${sid}] cart recovery: line items unavailable, sending without them: ${err instanceof Error ? err.message : String(err)}`)
    }
    const itemsText = items.length ? items.join("\n") : null

    // Claim BEFORE sending. The primary key is the session id, so a redelivered
    // event (or a race) finds the row and stops: a crash between claim and send
    // drops one reminder, it never doubles one.
    const { error: claimErr } = await adminClient.from("checkout_recoveries").insert({
      session_id: sid,
      email: pre.email,
      status: "skipped",
      reason: CART_RECOVERY_SENDING,
      recovery_url: pre.recoveryUrl,
      items: itemsText,
    })
    if (claimErr) {
      // deno-lint-ignore no-explicit-any
      if ((claimErr as any).code === "23505") {
        console.log(`[${sid}] cart recovery already handled; not sending again`)
      } else {
        console.error(`[${sid}] cart recovery claim failed, NOT sending: ${claimErr.message}`)
      }
      return
    }

    if (!RESEND_API_KEY) {
      await recordCartRecovery({ session_id: sid, email: pre.email, status: "skipped", reason: "resend_api_key_missing", recovery_url: pre.recoveryUrl, items: itemsText })
      console.error(`[${sid}] cart recovery: RESEND_API_KEY missing; not sent`)
      return
    }

    const built = buildCartRecoveryEmail({ firstName: pre.firstName, items, recoveryUrl: pre.recoveryUrl })
    // The same one-click unsubscribe (RFC 8058) the marketing senders use, list 'cart'.
    const { html: unsubHtml, headers: unsubHeaders } = await applyUnsub(built.html, pre.email, "cart")
    const { html: unsubText } = await applyUnsub(built.text, pre.email, "cart")
    // UTM tags on every edeninstitute.health link (hard gate 2026-10-28, email-utm.ts). The
    // Stripe recovery link is on Stripe's host and is left alone.
    const cartTag = { medium: "nurture", campaign: "cart_recovery" } as const
    const html = tagEmailHtml(unsubHtml, cartTag)
    const text = tagEmailText(unsubText, cartTag)
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        // Resend dedupes the same key for 24 hours: a second guard behind the claim.
        "Idempotency-Key": `cart-recovery:${sid}`,
      },
      body: JSON.stringify({
        // Signed "Camila", so it sends as her (founder choice 2026-09-28), like the
        // other personal notes. Deliberately not FROM_EMAIL, which is the brand sender.
        from: "Camila at The Eden Institute <hello@edeninstitute.health>",
        reply_to: "hello@edeninstitute.health",
        to: [pre.email],
        subject: built.subject,
        html,
        text,
        headers: unsubHeaders,
      }),
    })
    const out = await res.json().catch(() => ({})) as { id?: string; message?: string }
    if (!res.ok) {
      const reason = `send_failed: ${res.status} ${out?.message ?? ""}`.trim().slice(0, 500)
      await recordCartRecovery({ session_id: sid, email: pre.email, status: "skipped", reason, recovery_url: pre.recoveryUrl, items: itemsText })
      console.error(`[${sid}] cart recovery ${reason}`)
      return
    }
    await recordCartRecovery({
      session_id: sid,
      email: pre.email,
      status: "sent",
      reason: null,
      recovery_url: pre.recoveryUrl,
      items: itemsText,
      resend_id: out?.id ?? null,
    })
    console.log(`[${sid}] cart recovery sent to ${pre.email} (Resend id=${out?.id ?? "(none)"})`)
  } catch (err) {
    console.error(`[${sid}] cart recovery threw (non-fatal):`, err instanceof Error ? err.message : String(err))
    await captureException(err, { function: "stripe-webhook", step: "handleCheckoutSessionExpired", session_id: sid })
  }
}

// ── Wired quiz cart reminder (2026-11-20, spec answers 15, 20-22, 26) ──
// Same precheck, cooldown and suppression as the store. Then the 50/50 holdout (a hash of the session id) and,
// for the "remind" half, a row scheduled for session created + 24 h that wired-pdf sends (wired-cart-send.ts,
// which checks everything again at send time). INSERT only: a redelivered event finds the row and stops, so it
// can never re-schedule a reminder that already went. Never throws.
async function handleWiredCartExpired(session: Stripe.Checkout.Session): Promise<void> {
  const sid = session.id
  const meta = (session.metadata ?? {}) as Record<string, string>
  const write = async (row: Record<string, unknown>) => {
    const { error } = await adminClient.from("checkout_recoveries").insert({ session_id: sid, ...row })
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code !== "23505") console.error(`[${sid}] wired cart recovery write failed: ${error.message}`)
  }
  try {
    // deno-lint-ignore no-explicit-any
    const pre = precheckExpiredSession(session as any, { wired: true })
    if (!pre.ok) {
      await write({ email: pre.email, status: "skipped", reason: pre.reason, recovery_url: pre.recoveryUrl })
      return
    }
    let facts: RecoveryFacts
    try {
      facts = await cartRecoveryFacts(pre.email, session.created)
    } catch (err) {
      await write({ email: pre.email, status: "skipped", reason: `lookup_failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500), recovery_url: pre.recoveryUrl })
      return
    }
    const skip = decideCartRecovery(facts)
    if (skip) {
      await write({ email: pre.email, status: "skipped", reason: skip, recovery_url: pre.recoveryUrl })
      return
    }
    const arm = await holdoutArm(sid)
    const createdMs = (session.created ?? Math.floor(Date.now() / 1000)) * 1000
    await write({
      email: pre.email, status: "skipped", recovery_url: pre.recoveryUrl, arm,
      reason: arm === "holdout" ? WIRED_HOLDOUT : WIRED_SCHEDULED,
      send_after: arm === "holdout" ? null : new Date(createdMs + WIRED_REMINDER_DELAY_MS).toISOString(),
      wired_pending_id: /^[0-9a-f-]{36}$/i.test(meta.wired_pending_id ?? "") ? meta.wired_pending_id : null,
    })
    console.log(`[${sid}] wired cart: arm ${arm}${arm === "remind" ? ", reminder scheduled for +24 h" : ", no reminder (holdout)"}`)
  } catch (err) {
    console.error(`[${sid}] wired cart recovery threw (non-fatal):`, err instanceof Error ? err.message : String(err))
    await captureException(err, { function: "stripe-webhook", step: "handleWiredCartExpired", session_id: sid })
  }
}

/** A recovered cart was paid for: note it on the original row. Never throws, never touches fulfilment. */
async function markCartRecovered(session: Stripe.Checkout.Session): Promise<void> {
  // deno-lint-ignore no-explicit-any
  const from = (session as any).recovered_from as string | null | undefined
  if (!from) return
  try {
    const { error } = await adminClient.from("checkout_recoveries")
      .update({ recovered_session_id: session.id, recovered_at: new Date().toISOString() })
      .eq("session_id", from)
    if (error) console.error(`[${session.id}] recovered_from ${from}: checkout_recoveries update failed: ${error.message}`)
    else console.log(`[${session.id}] completed a recovered cart (from ${from})`)
  } catch (err) {
    console.error(`[${session.id}] markCartRecovered failed (non-fatal):`, err instanceof Error ? err.message : String(err))
  }
}

// ---------- Helpers ----------

async function resolveSupabaseUserId(
  subscription: Stripe.Subscription,
): Promise<string | null> {
  const metaUserId = subscription.metadata?.supabase_user_id
  if (metaUserId) return metaUserId

  const customerId = typeof subscription.customer === "string"
    ? subscription.customer
    : subscription.customer.id

  const { data, error } = await adminClient
    .from("profiles")
    .select("user_id")
    .eq("stripe_customer_id", customerId)
    .maybeSingle()

  if (error) {
    console.error(`Customer lookup failed: ${error.message}`)
    return null
  }

  return data?.user_id ?? null
}

function tierFromLookupKey(key: string | null): "free" | "seed" | "root" | "practitioner" {
  if (!key) return "free"
  if (key.startsWith("seed")) return "seed"
  if (key.startsWith("root")) return "root"
  if (key.startsWith("practitioner")) return "practitioner"
  return "free"
}

function toIso(unixSeconds: number | null | undefined): string | null {
  if (!unixSeconds) return null
  return new Date(unixSeconds * 1000).toISOString()
}

// ── LearnWorlds course sale (charge.succeeded) ──
// The Foundations Course ($97) is sold on learn.edeninstitute.health. LearnWorlds
// is connected to this same Stripe account through Stripe Connect (Payment
// gateway → "Connected with: hello@edeninstitute.health"), so every course
// purchase lands here as a charge created by the LearnWorlds platform
// application. Classification lives in _shared/learnworlds-charge.ts:
//   - course_sale: `application` is set (optionally pinned to
//     LEARNWORLDS_STRIPE_APPLICATION_ID), no invoice, none of our metadata keys;
//   - review: the description mentions the course but there is no Connect
//     application (or a different application). Founder decision 2026-09-15:
//     NOT counted as a sale; the founder is emailed with the charge details;
//   - ignore: everything else (our own Checkout Sessions, invoices).
// The course_sales row uses the charge id as lw_event_id, so Stripe retries
// dedupe on the existing unique index. Never throws: a ledger miss must not
// fail the webhook.
async function recordLearnWorldsCourseSale(event: Stripe.Event, charge: Stripe.Charge) {
  try {
    const desc = charge.description ?? ""
    const decision = classifyLearnWorldsCharge(charge, Deno.env.get("LEARNWORLDS_STRIPE_APPLICATION_ID"))
    if (decision.kind === "ignore") {
      console.log(`charge.succeeded: not a LearnWorlds charge, ignored (charge=${charge.id}, ${decision.reason})`)
      return
    }
    if (decision.kind === "review") {
      console.warn(`charge.succeeded: possible course sale NOT counted, flagged for founder review (charge=${charge.id}, ${decision.reason})`)
      await notifyFounder(
        "Stripe charge to review: possible Foundations Course sale not counted",
        [
          "A Stripe charge looked like a Foundations Course sale but was NOT counted as one,",
          "because only charges from the LearnWorlds Connect application are counted.",
          "",
          `Reason: ${decision.reason}`,
          `Charge: ${charge.id}`,
          `Amount: ${(charge.amount / 100).toFixed(2)} ${(charge.currency ?? "usd").toUpperCase()}`,
          `Description: ${desc || "(none)"}`,
          `Created: ${new Date((charge.created ?? event.created) * 1000).toISOString()}`,
          "",
          "Open the charge in the Stripe dashboard to decide whether it is a course sale.",
        ].join("\n"),
      )
      return
    }

    const email = (charge.billing_details?.email ?? charge.receipt_email ?? "").toLowerCase() || null
    const { error } = await adminClient.from("course_sales").insert({
      lw_event_id: charge.id,
      product_id: null,
      product_title: desc || "LearnWorlds purchase",
      email,
      amount_cents: charge.amount,
      currency: charge.currency ?? "usd",
      occurred_at: new Date((charge.created ?? event.created) * 1000).toISOString(),
      raw: charge,
    })
    // 23505 = already recorded (Stripe retry). Expected, not a failure.
    // deno-lint-ignore no-explicit-any
    if (error && (error as any).code !== "23505") {
      console.error("charge.succeeded: course_sales insert failed", error)
      await captureException(error, { function: "stripe-webhook", step: "recordLearnWorldsCourseSale", charge: charge.id })
      return
    }
    console.log(`charge.succeeded: LearnWorlds course sale recorded (charge=${charge.id}, ${charge.amount} ${charge.currency}, ${email ?? "no email"})`)
  } catch (err) {
    console.error("charge.succeeded: recordLearnWorldsCourseSale threw", err)
    await captureException(err, { function: "stripe-webhook", step: "recordLearnWorldsCourseSale" })
  }
}
