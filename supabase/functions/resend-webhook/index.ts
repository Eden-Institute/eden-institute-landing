// supabase/functions/resend-webhook/index.ts
// Eden Apothecary — Resend outbound webhook handler.
// Launch-blocker #45 · Stage 2 follow-up · Manual §20.18 Supabase-as-SoT Waitlist.
//
// Purpose
//   Receives Resend events and (a) syncs waitlist state back to
//   public.waitlist_signups via the public.waitlist_apply_resend_event RPC,
//   and (b) logs engagement events (opens/clicks) to public.email_events for
//   the founder dashboard.
//
// Events subscribed at the Resend endpoint
//   contact.deleted
//   contact.updated   (Resend has NO contact.unsubscribed event — unsubscribes
//                      arrive as contact.updated with data.unsubscribed === true)
//   email.bounced
//   email.complained
//   email.opened      (engagement — see email_events; subscribe to enable)
//   email.clicked     (engagement — see email_events; subscribe to enable)
//   contact.topics.updated   (punch #22 — a family's choice on the preference page,
//                      recorded in email_topic_preferences; subscribe when topics go live)
//
// Topic choices (2026-11-04)
//   contact.topics.updated has its own path (recordTopicPreferences) and NEVER reaches
//   waitlist_apply_resend_event: unticking one topic is not leaving the list, and must not
//   become a global unsubscribe the way the 10/14 echo did. See _shared/email-topics.ts.
//
// Internal action taxonomy passed to the RPC
//   contact.unsubscribed   ← synthesized from contact.updated when data.unsubscribed=true
//   contact.deleted
//   email.bounced          (hard bounces auto-unsubscribe; soft logged only)
//   email.complained
//
// Echo of our own opt-out sync (2026-10-14)
//   contact-properties-sync pushes every opt-out Postgres already holds to Resend as
//   unsubscribed:true, so Resend Broadcasts skip those families. Resend then echoes each
//   push back here as contact.updated with unsubscribed=true. Read as a fresh unsubscribe,
//   that echo turned 178 HOMESCHOOL-LIST-ONLY opt-outs into GLOBAL unsubscribes on
//   2026-10-14 (founder rule 2026-09-17: honor only the list they left; repaired the same
//   night). So an unsubscribe for an address we already hold as an opt-out (a row in
//   resend_unsubscribe_sync, or a homeschool list opt-out) changes nothing here.
//
// Security
//   svix-standard HMAC-SHA256 signature verification with ±5 minute replay window.
//   Signing secret lives in RESEND_WEBHOOK_SECRET (Supabase Edge Function secret).
//
// Auth
//   verify_jwt = false declared in supabase/config.toml — Resend does not send a
//   Supabase JWT. Write authority comes from SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { decodeBase64 } from "https://deno.land/std@0.224.0/encoding/base64.ts";
import { parseTopicsUpdate, type TopicsUpdate } from "../_shared/email-topics.ts";
import { redactClickEvent, redactPrivateLink } from "../_shared/email-link-redact.ts";

const RESEND_WEBHOOK_SECRET = Deno.env.get("RESEND_WEBHOOK_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MAX_SKEW_MS = 5 * 60 * 1000;

interface ResendEvent {
  type: string;
  created_at?: string;
  data: Record<string, unknown>;
}

function corsHeaders(): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, svix-id, svix-timestamp, svix-signature",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

function constantTimeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function verifySvix(
  rawBody: string,
  id: string,
  timestamp: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  if (!id || !timestamp || !signatureHeader || !secret) return false;

  const tsMs = Number(timestamp) * 1000;
  if (Number.isNaN(tsMs)) return false;
  if (Math.abs(Date.now() - tsMs) > MAX_SKEW_MS) return false;

  const keyB64 = secret.startsWith("whsec_")
    ? secret.slice("whsec_".length)
    : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = decodeBase64(keyB64);
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    // Copy into an ArrayBuffer-backed view: the DOM lib rejects Uint8Array<ArrayBufferLike>.
    new Uint8Array(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const toSign = new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`);
  const sigBuf = await crypto.subtle.sign("HMAC", key, toSign);
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));

  const candidates = signatureHeader
    .split(" ")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("v1,"))
    .map((s) => s.slice("v1,".length));

  return candidates.some((c) => constantTimeEq(c, sigB64));
}

/** True when this unsubscribe only echoes an opt-out Postgres already holds (see header). */
async function isKnownOptOutEcho(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  email: string | null,
  contactId: string | null,
): Promise<boolean> {
  let address = (email ?? "").trim().toLowerCase();
  if (!address && contactId) {
    const { data } = await supabase
      .from("waitlist_signups")
      .select("email")
      .eq("resend_contact_id", contactId)
      .limit(1);
    address = String((data as Array<{ email?: string }> | null)?.[0]?.email ?? "").trim().toLowerCase();
  }
  if (!address) return false;
  const [pushed, listOptOut] = await Promise.all([
    supabase.from("resend_unsubscribe_sync").select("email").eq("email", address).eq("status", "ok").limit(1),
    supabase.from("email_list_unsubscribes").select("email").eq("email", address).eq("list", "homeschool").limit(1),
  ]);
  if (pushed.error || listOptOut.error) {
    // Fail toward the old behavior (a global unsubscribe) rather than drop a real opt-out.
    console.error("resend-webhook: echo check failed", pushed.error?.message, listOptOut.error?.message);
    return false;
  }
  return (pushed.data?.length ?? 0) > 0 || (listOptOut.data?.length ?? 0) > 0;
}

function extractEmails(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
}

// Resend tags arrive either as an array of {name,value} (the send-time shape)
// or, in some payloads, as a flat object map. Read a single tag value from
// whichever shape is present.
function tagValue(tags: unknown, name: string): string | null {
  if (Array.isArray(tags)) {
    for (const t of tags) {
      if (t && typeof t === "object" && (t as { name?: unknown }).name === name) {
        const v = (t as { value?: unknown }).value;
        return typeof v === "string" ? v : null;
      }
    }
    return null;
  }
  if (tags && typeof tags === "object") {
    const v = (tags as Record<string, unknown>)[name];
    return typeof v === "string" ? v : null;
  }
  return null;
}

// Log an engagement event (open/click) to public.email_events. These events
// carry no waitlist-state transition — they exist purely to power the founder
// dashboard's per-email / per-CTA engagement view. Idempotent: a redelivered
// event collides with the dedupe unique index and is treated as already stored.
async function logEngagementEvent(event: ResendEvent): Promise<Response> {
  const data = event.data ?? {};
  const eventType = event.type === "email.clicked" ? "clicked" : "opened";

  const emailId = typeof (data as { email_id?: unknown }).email_id === "string"
    ? String((data as { email_id: string }).email_id)
    : null;
  const recipient = extractEmails(
    (data as { to?: unknown }).to ?? (data as { email?: unknown }).email ?? null,
  )[0]?.trim().toLowerCase() ?? null;

  const clickedUrl = eventType === "clicked"
    ? (() => {
        const click = (data as { click?: { link?: unknown } }).click;
        const link = click?.link;
        // 2026-12-15: stored with the private part removed (a results link opens her children's results).
        return typeof link === "string" ? redactPrivateLink(link) : null;
      })()
    : null;

  const occurredAt =
    (typeof (data as { created_at?: unknown }).created_at === "string"
      ? String((data as { created_at: string }).created_at)
      : null) ??
    event.created_at ??
    new Date().toISOString();

  const campaign = tagValue((data as { tags?: unknown }).tags, "campaign");
  const emailKey = tagValue((data as { tags?: unknown }).tags, "email_key");

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.from("email_events").insert({
    resend_email_id: emailId,
    event_type: eventType,
    recipient,
    campaign,
    email_key: emailKey,
    clicked_url: clickedUrl,
    occurred_at: occurredAt,
    raw: redactClickEvent(event) as unknown as Record<string, unknown>, // the same link, redacted, in the raw copy
  });

  // 23505 = unique_violation → a duplicate redelivery; that's success for us.
  if (error && (error as { code?: string }).code !== "23505") {
    console.error("resend-webhook: email_events insert failed", error);
    return json({ error: "engagement_log_failed" }, 500);
  }

  return json({
    received: true,
    logged: eventType,
    email_key: emailKey,
    duplicate: !!error,
  });
}

/**
 * contact.topics.updated: record each topic choice in email_topic_preferences. Writes that
 * table and nothing else (see the header). A stored choice newer than this event is kept,
 * so a late retry cannot undo what the family chose since.
 */
async function recordTopicPreferences(update: TopicsUpdate): Promise<Response> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: stored, error: readErr } = await supabase
    .from("email_topic_preferences")
    .select("topic_id, changed_at")
    .eq("email", update.email)
    .in("topic_id", update.topics.map((t) => t.id));
  if (readErr) {
    console.error("resend-webhook: topic preference read failed", readErr.message);
    return json({ error: "handler_error" }, 500);
  }
  const storedAt = new Map(
    ((stored ?? []) as Array<{ topic_id: string; changed_at: string }>).map((r) => [r.topic_id, Date.parse(r.changed_at)]),
  );
  const eventAt = Date.parse(update.changedAt);
  const receivedAt = new Date().toISOString();
  const rows = update.topics
    .filter((t) => !((storedAt.get(t.id) ?? -Infinity) > eventAt))
    .map((t) => ({
      email: update.email,
      topic_id: t.id,
      subscription: t.subscription,
      changed_at: update.changedAt,
      received_at: receivedAt, // sent explicitly: an upsert leaves an omitted column at its first value
    }));
  if (rows.length) {
    const { error } = await supabase.from("email_topic_preferences").upsert(rows, { onConflict: "email,topic_id" });
    if (error) {
      console.error("resend-webhook: topic preference write failed", error.message);
      return json({ error: "handler_error" }, 500);
    }
  }
  return json({
    received: true,
    action: "topics.recorded",
    recorded: rows.length,
    skipped_older: update.topics.length - rows.length,
  });
}

// Map a raw Resend event to our internal action taxonomy.
// Returns null if the event carries no waitlist-state transition.
function normalizeEvent(event: ResendEvent):
  | { action: "contact.unsubscribed" | "contact.deleted" | "email.bounced" | "email.complained"; reason?: string }
  | null {
  const data = event.data ?? {};
  switch (event.type) {
    case "contact.deleted":
      return { action: "contact.deleted" };
    case "contact.updated":
      if ((data as { unsubscribed?: unknown }).unsubscribed === true) {
        return { action: "contact.unsubscribed", reason: "contact.updated_with_unsubscribed_true" };
      }
      return null; // profile change without unsubscribe — no action
    case "email.bounced":
      return { action: "email.bounced" };
    case "email.complained":
      return { action: "email.complained" };
    default:
      return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders() });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const rawBody = await req.text();
  const svixId = req.headers.get("svix-id") ?? "";
  const svixTimestamp = req.headers.get("svix-timestamp") ?? "";
  const svixSignature = req.headers.get("svix-signature") ?? "";

  const verified = await verifySvix(
    rawBody,
    svixId,
    svixTimestamp,
    svixSignature,
    RESEND_WEBHOOK_SECRET,
  );
  if (!verified) {
    console.warn("resend-webhook: signature verification failed", { svixId });
    return json({ error: "signature_verification_failed" }, 401);
  }

  let event: ResendEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  // Engagement events (opens/clicks) are logged for the founder dashboard but
  // do not affect waitlist state — handle them on their own path.
  if (event.type === "email.opened" || event.type === "email.clicked") {
    return await logEngagementEvent(event);
  }

  // Topic choices are recorded on their own path and never reach the unsubscribe RPC below.
  if (event.type === "contact.topics.updated") {
    const update = parseTopicsUpdate(event);
    if (!update) {
      console.warn("resend-webhook: contact.topics.updated payload not understood; nothing written");
      return json({ received: true, ignored: "topics_payload_unreadable" });
    }
    return await recordTopicPreferences(update);
  }

  const normalized = normalizeEvent(event);
  if (!normalized) {
    console.log("resend-webhook: no waitlist action", { type: event.type });
    return json({ received: true, ignored: event.type });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const data = event.data ?? {};
  const contactId = typeof (data as { id?: unknown }).id === "string"
    ? String((data as { id: string }).id)
    : null;

  const rawEmailField =
    (data as { email?: unknown }).email ??
    (data as { to?: unknown }).to ??
    null;
  const emails = extractEmails(rawEmailField);

  const metadataPatch: Record<string, unknown> = {
    resend_event_type: event.type,
    resend_action: normalized.action,
    resend_event_received_at: new Date().toISOString(),
  };
  if (normalized.reason) metadataPatch.resend_normalization_reason = normalized.reason;

  if (normalized.action === "email.bounced") {
    const bounce = (data as { bounce?: { type?: string; message?: string } }).bounce ?? {};
    metadataPatch.bounce_type = bounce.type ?? "unknown";
    if (bounce.message) metadataPatch.bounce_message = bounce.message;
  }
  if (normalized.action === "email.complained") {
    metadataPatch.complaint_received = true;
  }
  if (normalized.action === "contact.deleted") {
    metadataPatch.resend_contact_deleted = true;
  }

  try {
    // Email-keyed events may carry multiple recipients.
    if (normalized.action === "email.bounced" || normalized.action === "email.complained") {
      let totalRows = 0;
      for (const em of emails) {
        const { data: rows, error } = await supabase.rpc("waitlist_apply_resend_event", {
          p_event_type: normalized.action,
          p_contact_id: null,
          p_email: em,
          p_metadata_patch: metadataPatch,
        });
        if (error) throw error;
        totalRows += Number(rows ?? 0);
      }
      return json({
        received: true,
        action: normalized.action,
        source_type: event.type,
        emails: emails.length,
        rows: totalRows,
      });
    }

    // Contact-keyed actions (contact.unsubscribed, contact.deleted) — match by contact_id with email fallback.
    const primaryEmail = emails[0] ?? null;
    if (normalized.action === "contact.unsubscribed" && await isKnownOptOutEcho(supabase, primaryEmail, contactId)) {
      console.log("resend-webhook: unsubscribe echoes a known opt-out; no change", { contactId });
      return json({ received: true, ignored: "known_optout_echo", contact_id: contactId });
    }
    const { data: rows, error } = await supabase.rpc("waitlist_apply_resend_event", {
      p_event_type: normalized.action,
      p_contact_id: contactId,
      p_email: primaryEmail,
      p_metadata_patch: metadataPatch,
    });
    if (error) throw error;
    return json({
      received: true,
      action: normalized.action,
      source_type: event.type,
      contact_id: contactId,
      rows,
    });
  } catch (e) {
    console.error("resend-webhook: handler error", e);
    return json({ error: "handler_error" }, 500);
  }
});
