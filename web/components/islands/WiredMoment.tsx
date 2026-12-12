// Wired quiz v2 (2026-12-09): one "moment" on every quiz screen (the quiz, a teen/observer's link, her own questions,
// the pilot retake). A v1 bank takes one tap. A v2 bank (`answering: 'most_least'`) takes two: MOST like (green),
// then LEAST like (gray); the answer is {most, least}. "Change my first pick" takes the green one back.
// Hint lines: web/lib/wiredCopyV2.ts (DRAFT until her review page).

import { useRef, useState } from "react";
import { V2 } from "../../lib/wiredCopyV2";
import { fill } from "../../lib/wiredCopy";

export type MomentAnswer = string | { most: string; least: string };
export interface Moment { id: string; prompt: string; options: { id: string; text: string }[] }

const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3 transition-colors";
const plain = (on: boolean) => ({ borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: on ? "hsl(var(--eden-cream))" : "transparent" });
// MOST = the site's forest green (cream text); LEAST = gray (the spec's "green" and "gray").
const MOST = { borderColor: "hsl(var(--eden-forest))", backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const LEAST = { borderColor: "hsl(var(--eden-bark-light) / 0.5)", backgroundColor: "hsl(var(--eden-parchment-dark))", color: "hsl(var(--eden-bark-light))" };

// The answers still to choose from while the LEAST tap is due: a heavier dashed edge says "tap here".
const WAITING = { borderColor: "hsl(var(--eden-forest))", borderStyle: "dashed", borderWidth: 2, backgroundColor: "hsl(var(--background))" };

/** Remount per moment (key={moment.id}) so a half-answered moment never carries over. */
export default function WiredMoment({ moment, value, mostLeast, name, self = false, onAnswer }: {
  moment: Moment;
  value: MomentAnswer | undefined;
  mostLeast: boolean;
  /** The child's nickname, or "you" wording when the rater answers for herself / himself (self). */
  name: string;
  self?: boolean;
  onAnswer: (v: MomentAnswer) => void;
}) {
  const prev = value && typeof value === "object" ? value : null;
  const [most, setMost] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const hintBox = useRef<HTMLDivElement>(null);
  if (!mostLeast) {
    return <>{moment.options.map((o) => (
      <button key={o.id} type="button" className={choice} style={plain(value === o.id)} onClick={() => onAnswer(o.id)}>{o.text}</button>
    ))}</>;
  }
  const hint = most ? (self ? V2.leastHintSelf : V2.leastHint) : (self ? V2.mostHintSelf : V2.mostHint);
  // The hint is a box that turns green for the second tap: after one tap the screen must never look finished (a tester
  // tapped one answer, saw nothing move, and reported that the quiz had stopped, 2026-12-12).
  return <>
    <div ref={hintBox} tabIndex={-1} className="mt-3 rounded-md border-2 px-4 py-3" aria-live="polite" data-moment-step={most ? "least" : "most"}
      style={most ? MOST : { borderColor: "hsl(var(--eden-gold) / 0.6)" }}>
      <p className="font-body text-xs uppercase tracking-wide">{most ? V2.tapTwo : V2.tapOne}</p>
      <p className="font-body text-base font-semibold">{fill(hint, { name })}</p>
    </div>
    {moment.options.map((o) => {
      const isMost = most ? o.id === most : !!prev && o.id === prev.most;
      const isLeast = !most && !!prev && o.id === prev.least;
      return (
        <button key={o.id} type="button" className={choice} aria-pressed={isMost || isLeast}
          style={isMost ? MOST : isLeast ? LEAST : most ? WAITING : plain(false)}
          onClick={() => {
            if (!most) return setMost(o.id);
            // Never un-pick on a second tap of the same answer: it read as "nothing happens".
            if (o.id === most) return setAgain(true);
            onAnswer({ most, least: o.id });
          }}>
          {isMost && <span className="font-accent text-xs tracking-[0.15em] uppercase mr-2">{V2.mostTag}</span>}
          {isLeast && <span className="font-accent text-xs tracking-[0.15em] uppercase mr-2">{V2.leastTag}</span>}
          {o.text}
        </button>
      );
    })}
    {/* Below the answers, never above: a line appearing above would push them down under a finger about to tap again. */}
    {most && again && <p className="font-body text-sm font-semibold mt-3" role="status">{V2.sameTap}</p>}
    {most && <button type="button" className="block text-sm underline mt-4 min-h-[44px]" onClick={() => { setMost(null); setAgain(false); hintBox.current?.focus({ preventScroll: true }); }}>{V2.change}</button>}
  </>;
}
