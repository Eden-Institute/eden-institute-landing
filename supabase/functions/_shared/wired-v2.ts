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
  type Bank, closeWirings, type Domain, DOMAINS, PORTRAIT_BLEND, PORTRAIT_NONE, portraitCode, type RaterAnswers,
  rankWithTies, scoreRater, tieQuestions,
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

// Re-exported for the tests and the results layer.
export { closeWirings, DOMAINS, rankWithTies };
