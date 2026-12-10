// Wired quiz v2 (2026-12-09): the steps after the how-often answers, asked by wired-next (which stores nothing):
//   - the tie-breaker round (only when wirings are close): "Would [Nickname] rather...?", one tap each;
//   - "Which one sounds most like [Nickname]?": the top 3 portraits (name and Bible line held back), a blend, none.
// Calls onDone({tiebreak, portrait_pick}) for the submit. A v1 bank, an adult set or a Renaissance profile is done at
// once. If the server refuses the answers (400) the steps are skipped, never blocking a finished quiz: the plain
// score order applies (wired-submit re-checks everything anyway).

import { useEffect, useState } from "react";
import { nextQuizStep, WiredDark } from "../../lib/wiredApi";
import { fill } from "../../lib/wiredCopy";
import { V2 } from "../../lib/wiredCopyV2";

type Opt = { id: string; text: string; reveal?: { name: string; line: string } };
type Next =
  | { step: "tiebreak"; question: { id: string; prompt: string; options: Opt[] }; n: number; of: number }
  | { step: "portrait"; prompt: string; options: Opt[] }
  | { step: "done" };
export interface V2Extra { tiebreak?: Record<string, string>; portrait_pick?: string }

const btn = "inline-flex items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-6 py-3 rounded-md transition-opacity hover:opacity-90";
const forest = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3 transition-colors";
const choiceStyle = { borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: "transparent" };

export default function WiredV2Steps({ bankVersion, answers, name, cred, portrait = true, onDone, onDark }: {
  bankVersion: string;
  answers: { scenarios: unknown; frequency: unknown };
  name: string;
  cred?: string;
  portrait?: boolean;
  onDone: (extra: V2Extra) => void;
  onDark?: () => void;
}) {
  const [tiebreak, setTiebreak] = useState<Record<string, string>>({});
  const [next, setNext] = useState<Next | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Opt | null>(null);

  useEffect(() => {
    let live = true;
    setNext(null);
    setFailed(false);
    nextQuizStep({ bank_version: bankVersion, answers: { ...answers, tiebreak }, portrait }, cred)
      .then(({ status, data }) => {
        if (!live) return;
        if (status === 400) return onDone({});
        if (status !== 200) return setFailed(true);
        const n = data as unknown as Next;
        if (n.step === "done") return onDone(Object.keys(tiebreak).length ? { tiebreak } : {});
        setNext(n);
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof WiredDark && onDark) onDark();
        else setFailed(true);
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tiebreak, attempt]);

  if (failed) {
    return <>
      <p className="font-body text-base" role="alert">{V2.couldNotLoad}</p>
      <button type="button" className={`${btn} mt-4`} style={forest} onClick={() => setAttempt(attempt + 1)}>{V2.tryAgain}</button>
    </>;
  }
  if (!next || next.step === "done") return <p className="font-body text-base">{V2.loading}</p>;

  if (next.step === "tiebreak") {
    const q = next.question;
    return <>
      {next.n === 1 && <p className="mb-3">{V2.tiebreakIntro}</p>}
      <p className="font-body text-xs text-muted-foreground mb-2">{next.n} of {next.of}</p>
      <h2 className="font-display text-xl">{fill(q.prompt, { name })}</h2>
      {q.options.map((o) => (
        <button key={o.id} type="button" className={choice} style={choiceStyle}
          onClick={() => setTiebreak({ ...tiebreak, [q.id]: o.id })}>{o.text}</button>
      ))}
    </>;
  }

  const done = (o: Opt) => onDone({ ...(Object.keys(tiebreak).length ? { tiebreak } : {}), portrait_pick: o.id });
  // After her tap on a portrait: its wiring's name and the held-back "Like ..." line (approved method, page 2).
  if (picked?.reveal) {
    return <>
      <h2 className="font-display text-2xl">{picked.reveal.name}</h2>
      <p className="mt-3">{picked.text}</p>
      {picked.reveal.line && <p className="mt-2 italic">{picked.reveal.line}</p>}
      <button type="button" className={`${btn} mt-6`} style={forest} onClick={() => done(picked)}>{V2.next}</button>
    </>;
  }
  return <>
    <p className="mb-3">{fill(V2.portraitIntro, { name })}</p>
    <h2 className="font-display text-xl">{fill(next.prompt, { name })}</h2>
    {next.options.map((o) => (
      <button key={o.id} type="button" className={choice} style={choiceStyle}
        onClick={() => (o.reveal ? setPicked(o) : done(o))}>{o.text}</button>
    ))}
  </>;
}
