// The unfinished quiz, kept on HER device only (Camila 2026-12-18, NP chat, "Both fixes", words "Use as written").
// Why: a K-2 tester answered for ~11 minutes, tapped a link, and lost every answer (client_errors 12/18 15:32 UTC).
//
// What is kept: what the quiz already holds in memory while she answers (her child's nickname and grade, the school
// year, the moment / how-often / family / ranking answers, which step she was on) and the question set's version.
// NOT kept: her email or first name. Never sent anywhere: this is localStorage on this browser, nothing more. It is
// cleared when the quiz is saved, when she presses "Start over", when the question set has changed, and after
// DRAFT_MAX_AGE_DAYS. The July retake (the private /wired/retake link) never uses it.

export const DRAFT_KEY = "eden_wired_draft";
export const DRAFT_VERSION = 1;
/** A draft whose quiz was started longer ago than this is dropped (a shared family computer should not hold a child's answers for long). */
export const DRAFT_MAX_AGE_DAYS = 14;

/** The steps a draft can resume at. The v2 tie-breaker/portrait step restarts from its first tap (a few taps). */
export const DRAFT_STEPS = ["scenario", "frequency", "family", "ranking", "v2", "email"] as const;
export type DraftStep = typeof DRAFT_STEPS[number];

export interface QuizDraft {
  v: number;
  saved_at: string;
  step: DraftStep;
  i: number;
  nickname: string;
  grade: number;
  plan_year: "this" | "next" | null;
  bank_set: string;
  bank_version: string;
  scenarios: Record<string, unknown>;
  frequency: Record<string, number>;
  family: Record<string, string>;
  ranking: string[];
  skipped_ranking: boolean;
  started_at: string | null;
}

function store(): Storage | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

export function saveDraft(d: Omit<QuizDraft, "v" | "saved_at">, now: Date = new Date()): void {
  try { store()?.setItem(DRAFT_KEY, JSON.stringify({ v: DRAFT_VERSION, saved_at: now.toISOString(), ...d })); } catch { /* full or blocked: the quiz still works */ }
}

export function clearDraft(): void {
  try { store()?.removeItem(DRAFT_KEY); } catch { /* nothing kept */ }
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** A usable draft, or null (a missing, broken, foreign, stale or too-old draft is removed). */
export function loadDraft(now: Date = new Date()): QuizDraft | null {
  let raw: string | null = null;
  try { raw = store()?.getItem(DRAFT_KEY) ?? null; } catch { return null; }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as QuizDraft;
    // From when she started the quiz (not her last answer), so 14 days is 14 days; saved_at if no start time.
    const age = now.getTime() - Date.parse(d.started_at ?? d.saved_at);
    const ok = d.v === DRAFT_VERSION && Number.isFinite(age) && age >= 0 && age <= DRAFT_MAX_AGE_DAYS * 86_400_000
      && (DRAFT_STEPS as readonly string[]).includes(d.step) && Number.isInteger(d.i) && d.i >= 0
      && typeof d.nickname === "string" && d.nickname.trim().length > 0 && d.nickname.length <= 40
      && Number.isInteger(d.grade) && d.grade >= 0 && d.grade <= 12
      && typeof d.bank_set === "string" && typeof d.bank_version === "string"
      && isObj(d.scenarios) && isObj(d.frequency) && isObj(d.family) && Array.isArray(d.ranking);
    if (ok) return d;
  } catch { /* broken */ }
  clearDraft();
  return null;
}
