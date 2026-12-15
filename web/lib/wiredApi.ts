// Fearfully & Wonderfully Wired (W4): how the /wired islands reach the wired-* edge functions.
// Plain fetch with the publishable key (like EsaInvoiceForm), no Supabase client.
//
// DARK until launch: the functions answer 404 unless WIRED_ENABLED is on. For a preview, the
// browser may hold the private pass in localStorage ("eden_wired_preview"); it is sent as the
// x-wired-preview header and nowhere else. Storage access is wrapped: a private window works the
// same, it just never has a pass.
//
// The results token: kept in localStorage ("eden_wired_results") on HER device so she can come back
// to her results; it never goes in a URL we build, and the results page strips any ?t= it arrives with.

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
export const PREVIEW_KEY = "eden_wired_preview";
// 2026-11-22 testers-only pilot: a selected tester's pass from her "You're in" button (/wired#pilot=, saved by the
// head script src/lib/wiredPreviewLink.ts). Sent as x-wired-pass, which opens the dark quiz for a SELECTED tester only
// while the pilot switch is on (supabase/functions/_shared/wired-pilot-pass.ts). Without it, the call's own link
// (her results token, a retake link, a rater code) or her saved results token is sent, so later emails work on any
// device. Never sent with the preview pass (that already opens everything) and never to create-checkout.
import { getCheckoutAttribution } from "@/lib/attribution";

export const PILOT_KEY = "eden_wired_pilot";
export const RESULTS_KEY = "eden_wired_results";

function readStore(k: string): string | null {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}
export function writeStore(k: string, v: string | null): void {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* private window: nothing kept */
  }
}
export const savedResultsToken = () => readStore(RESULTS_KEY);

export class WiredDark extends Error {}

export interface WiredResponse<T> { status: number; data: T }

type CallInit = { method: "GET" | "POST"; query?: string; body?: unknown; cred?: unknown; noPass?: boolean; extra?: Record<string, string> };

// ── 2026-12-15 privacy fix (results link hole): her own family link vs the one-child link ──
// The quiz screen now gets a link for the ONE child just finished unless the save proves her own family. Her saved
// results link rides in its own header (x-wired-results), so a pilot or preview pass never hides it, and her July
// retake link (x-wired-retake) proves that one child. A one-child link never replaces a family-wide one on the device:
// it is kept for this tab only (SCREEN_KEY, sessionStorage) and the results page reads it first.
export const SCREEN_KEY = "eden_wired_screen";
export const RETAKE_KEY = "eden_wired_retake";

/** What a results link opens, read from its own (signed, not secret) payload; the server still checks every link. */
export function linkScope(token: string | null): "family" | "child" | null {
  if (!token) return null;
  try {
    const p = JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
    if (p?.p !== "results") return null;
    return typeof p.c === "string" ? "child" : "family";
  } catch {
    return null;
  }
}
function readSession(k: string): string | null {
  try { return window.sessionStorage.getItem(k); } catch { return null; }
}
function writeSession(k: string, v: string | null): void {
  try { if (v === null) window.sessionStorage.removeItem(k); else window.sessionStorage.setItem(k, v); } catch { /* nothing kept */ }
}
/**
 * Keep the link wired-submit gave: a family-wide one is saved for good; a one-child one is saved only when no
 * family-wide link is saved on this device, else it is kept for this tab only.
 */
export function keepResultsToken(token: string): void {
  if (linkScope(token) === "child" && linkScope(readStore(RESULTS_KEY)) === "family") {
    writeSession(SCREEN_KEY, token);
    return;
  }
  writeSession(SCREEN_KEY, null);
  writeStore(RESULTS_KEY, token);
}
/** The link the results page opens: this tab's one-child link first, else the saved one. */
export const screenResultsToken = () => readSession(SCREEN_KEY) || readStore(RESULTS_KEY);
/** An emailed link (?t=) arrived: it is saved, and this tab's one-child link is dropped. */
export const forgetScreenToken = () => writeSession(SCREEN_KEY, null);

/** The x-wired-pass value for a call: her pilot pass, else the call's own link, else her saved results token. */
export function testerPass(cred?: unknown): string | null {
  const own = typeof cred === "string" && cred ? cred : null;
  return readStore(PILOT_KEY) || own || readStore(RESULTS_KEY);
}

async function call<T>(fn: string, init: CallInit): Promise<WiredResponse<T>> {
  const headers: Record<string, string> = { apikey: KEY };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const pass = readStore(PREVIEW_KEY);
  if (pass) headers["x-wired-preview"] = pass;
  else if (!init.noPass) {
    const tp = testerPass(init.cred);
    if (tp) headers["x-wired-pass"] = tp;
  }
  if (init.extra) for (const [k, v] of Object.entries(init.extra)) headers[k] = v;
  const res = await fetch(`${BASE}/${fn}${init.query ?? ""}`, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  if (res.status === 404 && (data as { error?: string })?.error === "not_found") throw new WiredDark("the quiz is not open yet");
  return { status: res.status, data };
}

export const getBank = (set: string, cred?: string) => call<Record<string, unknown>>("wired-bank", { method: "GET", query: `?set=${encodeURIComponent(set)}`, cred });
/** v2 (12/9): what to ask after the how-often answers (tie-breaker round, then the portrait step). Stores nothing. */
export const nextQuizStep = (body: { bank_version: string; answers: unknown; portrait?: boolean }, cred?: string) =>
  call<Record<string, unknown>>("wired-next", { method: "POST", body, cred });
/** v2 (12/9): [Nickname]'s turn (grades 3-5), by her results token: the 9 rounds, then her child's picks. */
export const kidTurn = (body: { action: "bank" | "submit"; token: string; child_id: string; picks?: Record<string, string>; started_at?: string | null }) =>
  call<Record<string, unknown>>("wired-kid", { method: "POST", body, cred: body.token });
/** The quiz save. Her saved results link (x-wired-results) and this tab's July retake link (x-wired-retake) go along as
 *  proof of her own family / that one child (2026-12-15), whatever pass rides in x-wired-pass. */
export const submitQuiz = (body: unknown) => {
  const extra: Record<string, string> = {};
  const saved = readStore(RESULTS_KEY);
  if (saved) extra["x-wired-results"] = saved;
  const retake = readSession(RETAKE_KEY);
  if (retake) extra["x-wired-retake"] = retake;
  return call<Record<string, unknown>>("wired-submit", { method: "POST", body, cred: (body as { token?: unknown })?.token, extra });
};
export const getResults = (token: string, childId?: string) =>
  call<Record<string, unknown>>("wired-results", { method: "POST", body: { token, ...(childId ? { child_id: childId } : {}) }, cred: token });
export const getMatches = (body: unknown) => call<Record<string, unknown>>("wired-matches", { method: "POST", body, cred: (body as { token?: unknown })?.token });
/** The July yearly-retest link (/wired/retake?r=): the child's nickname, the assumed grade and her email. */
export interface RetakeInfo { status: string; child_id?: string; nickname?: string; grade?: number; email?: string }
export const getRetake = (r: string) => call<RetakeInfo>("wired-retake", { method: "POST", body: { r }, cred: r });

/** W6: the wired cart. create-checkout verifies the token and children, then answers { url } (Stripe).
 *  Carries the same purchase attribution as every other buy box (marketing audit sec 5, fix 1, 2026-11-30):
 *  create-checkout's Wired branch already stamps body.attribution as attr_* / attr_last_* / ga_* metadata and
 *  stripe-webhook copies it onto the order, but this call never sent it, so every Wired sale arrived unattributed.
 *  getCheckoutAttribution() never throws (it returns {} on any failure), so it cannot stop a buyer reaching Stripe. */
export type WiredBuy = "blueprint" | "family_map" | "blueprint_upgrade" | "family_map_upgrade";
export const startWiredCheckout = (body: { token: string; product: WiredBuy; child_ids?: string[]; reminder_consent?: boolean }) =>
  call<{ url?: string; error?: string; code?: string }>("create-checkout", {
    method: "POST",
    body: { lookup_key: "wired_cart", attribution: getCheckoutAttribution(), ...body },
    noPass: true,
  });

/** W9: the teen link (grade 9+, age picked from 10-18; 13+ gets { url }, under 13 gets { under_13: true }). */
export const getTeenLink = (body: { token: string; child_id: string; age: number }) =>
  call<{ url?: string; under_13?: boolean; error?: string }>("wired-teen-link", { method: "POST", body, cred: body.token });
/** W9: people she invites for a Blueprint child (list / add / remove). */
export interface ObserverRow { id: string; label: string | null; email: string; status: "invited" | "answered" | "expired" }
export const observers = (body: { token: string; child_id: string; action: "list" | "add" | "remove"; email?: string; label?: string; observer_id?: string }) =>
  call<{ observers?: ObserverRow[]; max?: number; error?: string }>("wired-observers", { method: "POST", body, cred: body.token });
/** W9: the teen / observer side of the quiz (their private link code, never a family token). */
export const rater = (body: { kind: "teen" | "observer"; code: string; action: "context" | "submit"; bank_version?: string; answers?: unknown; started_at?: string | null }) =>
  call<{ nickname?: string; mom?: string; set_kind?: string; label?: string | null; status?: string; error?: string }>("wired-rater", { method: "POST", body, cred: raterPass(body.kind, body.code) });
/** A rater page's pass (its own private link, which wired-pilot-pass.ts traces to the family). */
export const raterPass = (kind: "teen" | "observer", code: string) => `rater:${kind}:${code}`;
/** W9: "Delete my quiz data". request = email the confirm link; confirm = delete. */
export const deleteData = (body: { action: "request" | "confirm"; token?: string; email?: string }) =>
  call<{ ok?: boolean; deleted?: boolean; error?: string }>("wired-delete", { method: "POST", body, cred: body.token });

/** W12: the pilot (dark behind WIRED_PILOT_OPEN). apply = the application; status/survey/retake use her results token. */
export const pilot = (body: Record<string, unknown>) =>
  call<Record<string, unknown>>("wired-pilot", { method: "POST", body, cred: body.token });

/**
 * True when the quiz is dark for this visitor (no preview pass): one light request (the K-2 questions, which
 * wired-bank caches for 5 minutes), the same check /wired makes. A network error is NOT "dark" (false).
 */
export async function wiredIsDark(): Promise<boolean> {
  try {
    await getBank("k2");
    return false;
  } catch (err) {
    return err instanceof WiredDark;
  }
}
