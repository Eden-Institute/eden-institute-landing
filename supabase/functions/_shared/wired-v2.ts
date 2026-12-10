// supabase/functions/_shared/wired-v2.ts
//
// Wired quiz v2 (2026-12-09, Wired_Quiz_v2_Redesign.md "Build spec for Lane 2"): the steps between the last
// how-often answer and the email step. PURE (no I/O): wired-next asks them, wired-submit re-derives and checks them.
//
//   1. Tie-breaker (item 4): when the 2nd and/or 3rd wiring sits within the bank's line of the 1st, up to 3
//      "Would [Nickname] rather...?" questions, one statement per close wiring (wired-engine tieQuestions).
//   2. "Which one sounds most like [Nickname]?" (item 5): the top 3 portraits, shuffled, wiring name and Bible line
//      held back, plus "A blend of two of these" and "None of these really". Her pick sets the home wiring.
//
// Portrait text = the APPROVED short version (Wired_Quiz_Wiring_Writeups.md, Nov 18) with its two give-aways taken
// out: the closing "Like [Bible person]..." sentence, and the wiring's own name at the start of a sentence
// ("Storytellers love..." becomes "They love..."). Nothing else is reworded. The held-back sentence and the wiring's
// name are shown after her tap (portraitReveal). Method approved on review page 2, 2026-12-09 19:12 CT.

import {
  AnswerError, type Bank, closeWirings, type Domain, DOMAINS, type Home, homeWiring, PORTRAIT_BLEND, PORTRAIT_NONE, portraitCode, type RaterAnswers,
  rankDomains, rankWithTies, type Scores, scoreRater, type StatementRound, tieQuestions,
} from './wired-engine.ts';
import { WIRED_PDF_COPY } from './wired-pdf-content.ts';

/** The approved short version with the wiring name and the Bible line held back. */
export function portraitText(d: Domain): string {
  const w = WIRED_PDF_COPY.writeups[d];
  let s = w.short.join(' ').trim();
  const like = s.lastIndexOf(' Like ');
  if (like > 0) s = s.slice(0, like).trim();
  const plural = new RegExp(`(^|[.!?]\\s+)${w.name}s\\b`, 'g');
  s = s.replace(plural, '$1They');
  return s;
}

/** What her tap reveals: the wiring's name and the held-back "Like ..." sentence, both approved text. */
export function portraitReveal(d: Domain): { name: string; line: string } {
  const w = WIRED_PDF_COPY.writeups[d];
  const s = w.short.join(' ').trim();
  const like = s.lastIndexOf(' Like ');
  return { name: w.name, line: like > 0 ? s.slice(like + 1).trim() : '' };
}

export const V2_COPY = {
  // DRAFT screen words (pending her review page; the spec's own words where it gives them).
  portraitPrompt: 'Which one sounds most like {name}?',
  portraitPromptSelf: 'Which one sounds most like you?',
  portraitBlend: 'A blend of two of these',
  portraitNone: 'None of these really',
} as const;

export type NextStep =
  | { step: 'tiebreak'; question: { id: string; prompt: string; options: { id: string; text: string }[] }; of: number; n: number }
  | { step: 'portrait'; prompt: string; options: { id: string; text: string; reveal?: { name: string; line: string } }[] }
  | { step: 'done' };

function shuffle<T>(xs: T[], random: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * What the page asks next, from the answers so far (scenarios + how-often complete; tie-breaker answers so far).
 * Throws AnswerError (via scoreRater) on incomplete or invalid answers. `portrait: false` (teen / observer raters)
 * skips the portrait step. The adult set has no tie-breaker and its portrait step waits on "you" wording, so it
 * is done straight away.
 */
export function nextStep(bank: Bank, answers: RaterAnswers, name: string, opts: { portrait: boolean; random?: () => number }): NextStep {
  const random = opts.random ?? Math.random;
  if (bank.answering !== 'most_least') return { step: 'done' };
  const tb = answers.tiebreak ?? {};
  // Score without the tie answers first: the questions are derived from the untouched scores.
  const base = scoreRater(bank, { ...answers, tiebreak: undefined, portrait_pick: undefined });
  const qs = tieQuestions(bank, base.scores, base.frequency);
  const open = qs.findIndex((q) => !tb[q.id]);
  if (open >= 0) {
    const q = qs[open];
    return {
      step: 'tiebreak', n: open + 1, of: qs.length,
      question: { id: q.id, prompt: fill(bank.tiebreak!.prompt, name), options: shuffle(q.options, random).map((o) => ({ id: o.id, text: o.text })) },
    };
  }
  if (!opts.portrait || bank.set_kind === 'adult') return { step: 'done' };
  // Validates the tie answers too (unknown question, wrong choice).
  const full = scoreRater(bank, { ...answers, portrait_pick: undefined });
  if (full.renaissance) return { step: 'done' };
  return {
    step: 'portrait',
    prompt: fill(V2_COPY.portraitPrompt, name),
    options: [
      ...shuffle(full.top3, random).map((d) => ({ id: portraitCode(d), text: portraitText(d), reveal: portraitReveal(d) })),
      { id: PORTRAIT_BLEND, text: V2_COPY.portraitBlend },
      { id: PORTRAIT_NONE, text: V2_COPY.portraitNone },
    ],
  };
}

/** The tie-breaker questions this answer set needed (for the submit check): every one must be answered. */
export function missingTieAnswers(bank: Bank, answers: RaterAnswers): string[] {
  if (!bank.tiebreak) return [];
  const base = scoreRater(bank, { ...answers, tiebreak: undefined, portrait_pick: undefined });
  return tieQuestions(bank, base.scores, base.frequency).map((q) => q.id).filter((id) => !answers.tiebreak?.[id]);
}

/** A portrait pick is kept only when it is blend / none or one of this answer set's top 3; anything else is dropped. */
export function cleanPortraitPick(bank: Bank, answers: RaterAnswers): string | undefined {
  const p = answers.portrait_pick;
  if (p === undefined) return undefined;
  if (p === PORTRAIT_BLEND || p === PORTRAIT_NONE) return p;
  const r = scoreRater(bank, { ...answers, portrait_pick: undefined });
  return r.top3.some((d) => portraitCode(d) === p) ? p : undefined;
}

const fill = (s: string, name: string) => s.replace(/\{name\}/g, name);

// ── The results page's headline block (PR 2; spec item 7) ──

export const DEFAULT_LINE = 10;

/**
 * The home wiring a results page shows. A v2 quiz: homeWiring with her portrait pick and the bank's line. A v1 quiz
 * (no portrait step was asked): the top score is home and the 2nd its side, as Camila chose for the 3 v1 families
 * (review page 2, 12/9 19:12: "the new results page built from their v1 scores, home = top score").
 */
export function resultsHome(input: { top3: Domain[]; scores: Scores; renaissance: boolean; v2: boolean; portraitPick?: string | null; line?: number }): Home {
  if (input.renaissance) return { kind: 'renaissance' };
  if (!input.v2) return { kind: 'home', wiring: input.top3[0], side: input.top3[1], by: 'lead' };
  return homeWiring(input.top3, input.scores, false, input.portraitPick, input.line ?? DEFAULT_LINE);
}

/** The approved pair blurb (Wired_Quiz_Pair_Blurbs.md, Nov 19) for two wirings, any order; [Nickname] left in place. */
export function pairBlurb(a: Domain, b: Domain): string | null {
  const [x, y] = [a, b].sort((p, q) => DOMAINS.indexOf(p) - DOMAINS.indexOf(q));
  return WIRED_PDF_COPY.pairs[`${x}+${y}`] ?? null;
}

/** The two wirings the side / blend line pairs: home + side, or the blend's two. Null for Renaissance. */
export function homePair(h: Home): [Domain, Domain] | null {
  return h.kind === 'home' ? [h.wiring, h.side] : h.kind === 'blend' ? h.wirings : null;
}

// ── [Nickname]'s turn (grades 3-5, spec item 6) ──
// Stored as its own session (rater_role 'child_via_parent', bank 'g35-kid-v1') and shown beside mom's results,
// NEVER blended: every other session read filters it out (wired-submit-flow raterRecord, wired-raters, wired-pdf-job).

export const KID_ROLE = 'child_via_parent';

/**
 * The child's turn has its own switch, the WIRED_KID_TURN_OPEN secret ("true" = on), so the rest of v2 can go live
 * while the privacy check (FTC COPPA FAQ, down 12/9) is still open. Off = the results page never offers it and
 * wired-kid refuses (404). Flipping it is a production change: on Camila's go only.
 */
export function kidTurnOpen(env: { get(k: string): string | undefined } = Deno.env): boolean {
  return env.get('WIRED_KID_TURN_OPEN') === 'true';
}
export interface KidBank { version: string; set_kind: 'g3_5'; kind: 'kid_turn'; prompt: string; rounds: StatementRound[] }

/** The kid bank with the scoring keys stripped (no wiring on any statement), statements shuffled per call. */
export function publicKidBank(bank: KidBank, random: () => number = Math.random) {
  return {
    version: bank.version,
    prompt: bank.prompt,
    rounds: bank.rounds.map((r) => ({ id: r.id, options: shuffle(r.options, random).map((o) => ({ id: o.id, text: o.text })) })),
  };
}

/**
 * +1 per pick; each wiring is offered 3 times, so a wiring's score is round(100 x picks / 3). Every round must be
 * answered with one of its own statements (AnswerError otherwise). Ties keep the fixed wiring order.
 */
export function scoreKidTurn(bank: KidBank, picks: Record<string, string>): { scores: Scores; top3: Domain[] } {
  if (!picks || typeof picks !== 'object') throw new AnswerError('no picks');
  const known = new Set(bank.rounds.map((r) => r.id));
  for (const k of Object.keys(picks)) if (!known.has(k)) throw new AnswerError(`unknown round ${k}`);
  const seen = Object.fromEntries(DOMAINS.map((d) => [d, 0])) as Scores;
  const got = Object.fromEntries(DOMAINS.map((d) => [d, 0])) as Scores;
  for (const r of bank.rounds) {
    for (const o of r.options) seen[o.domain]++;
    const pick = r.options.find((o) => o.id === picks[r.id]);
    if (!pick) throw new AnswerError(`round ${r.id}: pick one of its three`);
    got[pick.domain]++;
  }
  const scores = Object.fromEntries(DOMAINS.map((d) => [d, seen[d] ? Math.round((100 * got[d]) / seen[d]) : 0])) as Scores;
  const zero = Object.fromEntries(DOMAINS.map((d) => [d, 0])) as Scores;
  return { scores, top3: rankDomains(scores, zero).slice(0, 3) };
}

// Re-exported for the tests and the results layer.
export { closeWirings, DOMAINS, rankWithTies };
