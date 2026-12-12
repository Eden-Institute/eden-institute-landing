// supabase/functions/_shared/wired-pilot-email.ts
//
// Fearfully & Wonderfully Wired, W12: the two pilot selection emails, word for word from Camila's approved copy
// (Wired_Quiz_Pilot_Pieces.md section 5, APPROVED 2026-11-20 ~5:44 PM CT, "Use both as written"; snapshot in
// docs/wired-copy/Wired_Quiz_Pilot_Pieces.md):
//   selected -> "You're in! Your quiz is ready"   (button: Start the quiz -> /wired). SHORTER since 2026-12-12: 10 of the
//               first 14 testers never clicked; the month of steps sat above the button. Approved by Camila 12/12.
//   declined -> "Thank you for applying to test the Wired quiz"
// One email per application, ever. Sent by wired-pdf (every 5 minutes) once her choice has stood for
// UNDO_MINUTES, so a mis-tap on the founder page can be put back to "applied" before anything goes out.
// Never on any list: no unsubscribe row, and a declined applicant is never added anywhere (the application
// promises her answers are used only to choose the group and run the test). DARK: wired-pdf calls this only
// while WIRED_PILOT_OPEN is "true".

import { type Db, pg } from "./wired-submit-flow.ts";
import { BRAND, emailShell } from "./nurture-email-templates.ts";
import { tagEmailHtml, tagEmailText } from "./email-utm.ts";
import { SITE } from "./wired-email-tx.ts";
import { signWiredToken } from "./wired-token.ts";
import { SELECTION_UNDO_MINUTES } from "./wired-pilot.ts";

export const UNDO_MINUTES = SELECTION_UNDO_MINUTES;
export type SelectionKind = "selected" | "declined";
const ADDRESS = "Rooted in Faith Ventures LLC · 303 Holly Cir, Unit 3262, Clarksville, TN 37043";
const INK = "#E8E3DA";

interface Copy { subject: string; body: string[]; button?: { label: string; url: string } }
export const SELECTION_COPY: Record<SelectionKind, Copy> = {
  selected: {
    subject: "You're in! Your quiz is ready",
    body: [
      "You're in! Thank you for raising your hand to test Fearfully & Wonderfully Wired before it opens to everyone.",
      "You can start with just one child, and it takes about 10 minutes.",
      "[button]",
      "When you finish, a short survey gets you your child's Learner Blueprint, free. After that there are 3 more short surveys and one retake after 30 days, with a gift for each step.",
      "If anything is confusing or not working, just reply to this email. I read every one.",
    ],
    button: { label: "Start the quiz", url: `${SITE}/wired` },
  },
  declined: {
    subject: "Thank you for applying to test the Wired quiz",
    body: [
      "Thank you so much for applying to test Fearfully & Wonderfully Wired. So many families said yes that we couldn't fit everyone this round. We picked about 10 to 12 families for each grade group so every age is covered.",
      "You can still take the free quiz when it opens to everyone.",
      "Thank you for wanting to help. It means more than you know.",
    ],
  },
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** buttonUrl: the "You're in" button's real link (pilotButtonUrl, her pilot pass after the #); the words never change. */
export function buildSelectionEmail(kind: SelectionKind, firstName: string | null, buttonUrl?: string): { subject: string; html: string; text: string } {
  const base = SELECTION_COPY[kind];
  const c: Copy = base.button && buttonUrl ? { ...base, button: { ...base.button, url: buttonUrl } } : base;
  const name = firstName?.trim();
  const greeting = name ? `Hi ${name},` : "Hi,";
  const p = (s: string) => `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};">${esc(s)}</p>`;
  const button = c.button
    ? `<p style="margin:8px 0 24px 0;text-align:center;"><a href="${esc(c.button.url)}" style="display:inline-block;background:#2C3E2D;color:#FFFFFF;font-family:Georgia,serif;font-size:15px;font-weight:bold;text-decoration:none;padding:12px 26px;border-radius:4px;">${esc(c.button.label)}</a></p>`
    : "";
  const foot = `<tr><td style="font-family:Georgia,serif;font-size:12px;color:${INK};text-align:center;padding-top:6px;"><span style="color:${INK};text-decoration:none;">${esc(ADDRESS).replace(/(\d+)/g, "$1&#8203;")}</span></td></tr>`;
  const html = emailShell(
    p(greeting) + c.body.map((s) => (s === "[button]" ? button : p(s))).join("") +
      `<p style="margin:24px 0 0 0;font-family:Georgia,serif;font-size:16px;font-weight:bold;">Camila</p>` +
      `<p style="margin:4px 0 0 0;font-family:Georgia,serif;font-size:14px;">The Eden Institute</p>`,
    foot,
    { shopCard: false },
  );
  const tag = { medium: "nurture" as const, campaign: "wired_pilot", content: kind === "selected" ? "pilot_selected" : "pilot_declined" };
  const text = [greeting, ...c.body.map((s) => (s === "[button]" ? `${c.button!.label}: ${c.button!.url}` : s)), "Camila", "The Eden Institute", "", ADDRESS].join("\n\n");
  return { subject: c.subject, html: tagEmailHtml(html, tag), text: tagEmailText(text, tag) };
}

/**
 * 2026-11-22 testers-only pilot: the "Start the quiz" link carries her pilot pass after the # (a 'pilot' token for this
 * application, _shared/wired-pilot-pass.ts). The # part never reaches a server; the /wired head script saves it on her
 * device and wipes it from the address bar (src/lib/wiredPreviewLink.ts). UTM tags go before the # (email-utm.ts).
 */
export async function pilotButtonUrl(applicationId: string): Promise<string> {
  return `${SITE}/wired#pilot=${await signWiredToken({ familyId: applicationId, purpose: "pilot" })}`;
}

interface Row { id: string; email: string; first_name: string | null; status: string; decided_at: string }

/** Sends the selection emails whose choice has stood for UNDO_MINUTES. Claim -> send (Idempotency-Key per
 *  application) -> mark; a failed send releases the claim so the next run tries again (the key makes that safe). */
export async function sendDuePilotSelectionEmails(db: Db, o: { resendKey: string; from: string; replyTo: string; now?: Date; dryRun?: boolean }): Promise<Record<string, unknown>> {
  const now = o.now ?? new Date();
  const cutoff = encodeURIComponent(new Date(now.getTime() - UNDO_MINUTES * 60_000).toISOString());
  const rows = (await pg<Row[]>(db,
    `wired_pilot_applications?status=in.(selected,declined)&selection_email_kind=is.null&decided_at=lte.${cutoff}&select=id,email,first_name,status,decided_at&order=decided_at.asc&limit=10`)) ?? [];
  const out = { due: rows.length, sent: 0, failed: 0, details: [] as unknown[] };
  for (const r of rows) {
    const kind = r.status as SelectionKind;
    if (o.dryRun) { out.details.push({ application: r.id, kind, dry_run: true }); continue; }
    // Claim: only while her choice still stands and no email has been claimed for this application.
    const claimed = await pg<Row[]>(db,
      `wired_pilot_applications?id=eq.${r.id}&status=eq.${kind}&selection_email_kind=is.null&decided_at=lte.${cutoff}`, {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ selection_email_kind: kind }),
      });
    if (!claimed?.length) continue;
    const release = () => pg(db, `wired_pilot_applications?id=eq.${r.id}&selection_email_at=is.null`, {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ selection_email_kind: null }),
    }).catch(() => {});
    try {
      if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
      const mail = buildSelectionEmail(kind, r.first_name, kind === "selected" ? await pilotButtonUrl(r.id) : undefined);
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-pilot-selection:${r.id}` },
        body: JSON.stringify({ from: o.from, reply_to: o.replyTo, to: [r.email.trim()], subject: mail.subject, html: mail.html, text: mail.text, tags: [{ name: "category", value: `wired_pilot_${kind}` }] }),
      });
      const body = await res.json().catch(() => ({})) as { id?: string; message?: string };
      if (!res.ok) { await release(); out.failed++; out.details.push({ application: r.id, error: `${res.status} ${body.message ?? ""}`.trim() }); continue; }
      await pg(db, `wired_pilot_applications?id=eq.${r.id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ selection_email_at: now.toISOString(), selection_email_id: body.id ?? null }),
      });
      out.sent++; out.details.push({ application: r.id, kind, sent: true });
    } catch (err) {
      await release();
      out.failed++; out.details.push({ application: r.id, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
    }
  }
  return out;
}

/** Hours before a picked mom can be sent "You're in" again (about once a day). */
export const RESEND_AFTER_HOURS = 25;

/**
 * A picked mom who lost her email applied again (Lane NP, 2026-12-12): the same email, to the address on file.
 *   "sent"    it went now
 *   "earlier" the last one went within RESEND_AFTER_HOURS, so nothing is sent
 *   "none"    her first email has not gone yet (Camila can still undo the pick), or she is no longer selected
 *   "failed"  it could not be sent; the page asks her to try again
 * selection_email_kind is never cleared: the founder page reads it as "her email has gone" and must not offer Undo or
 * "Not this round" to a mom who was told she is in. The date moves first, so two posts at once send one email; a failed
 * send puts the old date back. A row claimed but never dated (a crash between claim and mark) counts as old.
 */
export async function resendSelectionEmail(db: Db, applicationId: string, o: { resendKey: string; from: string; replyTo: string; now?: Date }): Promise<"sent" | "earlier" | "none" | "failed"> {
  const now = o.now ?? new Date();
  const one = `wired_pilot_applications?id=eq.${applicationId}&status=eq.selected&selection_email_kind=eq.selected`;
  const row = (await pg<(Row & { selection_email_at: string | null })[]>(db, `${one}&select=id,email,first_name,status,decided_at,selection_email_at&limit=1`))?.[0];
  if (!row) return "none";
  const last = row.selection_email_at ?? row.decided_at;
  if (now.getTime() - Date.parse(last) < RESEND_AFTER_HOURS * 3_600_000) return row.selection_email_at ? "earlier" : "none";
  const same = row.selection_email_at ? `selection_email_at=eq.${encodeURIComponent(row.selection_email_at)}` : "selection_email_at=is.null";
  const claimed = await pg<Row[]>(db, `${one}&${same}`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ selection_email_at: now.toISOString() }),
  });
  if (!claimed?.length) return "earlier"; // another post a moment ago is sending it
  try {
    if (!o.resendKey) throw new Error("RESEND_API_KEY is not set");
    const mail = buildSelectionEmail("selected", row.first_name, await pilotButtonUrl(row.id));
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      // Its own key per send: the first email's key would answer with the old send for 24 hours.
      headers: { Authorization: `Bearer ${o.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `wired-pilot-selection-again:${row.id}:${now.getTime()}` },
      body: JSON.stringify({ from: o.from, reply_to: o.replyTo, to: [row.email.trim()], subject: mail.subject, html: mail.html, text: mail.text, tags: [{ name: "category", value: "wired_pilot_selected_again" }] }),
      signal: AbortSignal.timeout(15_000), // she is watching a "sending" screen
    });
    const body = await res.json().catch(() => ({})) as { id?: string; message?: string };
    if (!res.ok) throw new Error(`${res.status} ${body.message ?? ""}`.trim());
    if (body.id) await pg(db, one, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ selection_email_id: body.id }) }).catch(() => {});
    return "sent";
  } catch (err) {
    console.error("wired-pilot: could not resend the selection email:", err instanceof Error ? err.message : String(err));
    await pg(db, `${one}&selection_email_at=eq.${encodeURIComponent(now.toISOString())}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ selection_email_at: row.selection_email_at }) }).catch(() => {});
    return "failed";
  }
}
