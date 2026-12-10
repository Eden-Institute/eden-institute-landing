// Wired quiz v2 (2026-12-09): one "moment" on every quiz screen (the quiz, a teen/observer's link, her own questions,
// the pilot retake). A v1 bank takes one tap. A v2 bank (`answering: 'most_least'`) takes two: MOST like (green),
// then LEAST like (gray); the answer is {most, least}. Tapping the green one again takes it back.
// Hint lines: web/lib/wiredCopyV2.ts (DRAFT until her review page).

import { useState } from "react";
import { V2 } from "../../lib/wiredCopyV2";
import { fill } from "../../lib/wiredCopy";

export type MomentAnswer = string | { most: string; least: string };
export interface Moment { id: string; prompt: string; options: { id: string; text: string }[] }

const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3 transition-colors";
const plain = (on: boolean) => ({ borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: on ? "hsl(var(--eden-cream))" : "transparent" });
// MOST = the site's forest green (cream text); LEAST = gray (the spec's "green" and "gray").
const MOST = { borderColor: "hsl(var(--eden-forest))", backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const LEAST = { borderColor: "hsl(var(--eden-bark-light) / 0.5)", backgroundColor: "hsl(var(--eden-parchment-dark))", color: "hsl(var(--eden-bark-light))" };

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
  if (!mostLeast) {
    return <>{moment.options.map((o) => (
      <button key={o.id} type="button" className={choice} style={plain(value === o.id)} onClick={() => onAnswer(o.id)}>{o.text}</button>
    ))}</>;
  }
  const hint = most ? (self ? V2.leastHintSelf : V2.leastHint) : (self ? V2.mostHintSelf : V2.mostHint);
  return <>
    <p className="font-body text-base font-semibold mt-3" aria-live="polite">{fill(hint, { name })}</p>
    {moment.options.map((o) => {
      const isMost = most ? o.id === most : !!prev && o.id === prev.most;
      const isLeast = !most && !!prev && o.id === prev.least;
      return (
        <button key={o.id} type="button" className={choice} aria-pressed={isMost || isLeast}
          style={isMost ? MOST : isLeast ? LEAST : plain(false)}
          onClick={() => {
            if (!most) return setMost(o.id);
            if (o.id === most) return setMost(null);
            onAnswer({ most, least: o.id });
          }}>
          {isMost && <span className="font-accent text-xs tracking-[0.15em] uppercase mr-2">{V2.mostTag}</span>}
          {isLeast && <span className="font-accent text-xs tracking-[0.15em] uppercase mr-2">{V2.leastTag}</span>}
          {o.text}
        </button>
      );
    })}
  </>;
}
