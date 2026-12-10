// Wired quiz v2 (2026-12-09, item 6): [Nickname]'s turn on the results page, grades 3-5, optional.
// "Want to hear what [Nickname] says?" -> 9 "Would you rather...?" rounds that mom reads aloud and taps -> wired-kid.
// Shown beside her own results ("What you see / What [Nickname] says"), never blended. Only the picks go to the
// server, by her results token; nothing about the child is asked here. The approved privacy line sits under the
// button (review page 2, 12/9 19:12). Copy: web/lib/wiredResultsV2.ts.

import { useState } from "react";
import type { Domain } from "../../../supabase/functions/_shared/wired-engine";
import { kidTurn, WiredDark } from "../../lib/wiredApi";
import { fill } from "../../lib/wiredCopy";
import { V2 } from "../../lib/wiredCopyV2";
import { KID_PRIVACY_LINE, KID_TURN, KID_TURN_DRAFT } from "../../lib/wiredResultsV2";
import { WIRING_WRITEUPS } from "../../lib/wiredWriteups";

type KidBank = { version: string; prompt: string; rounds: { id: string; options: { id: string; text: string }[] }[] };

const btn = "inline-flex items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-6 py-3 rounded-md";
const forest = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3 transition-colors";
const choiceStyle = { borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: "hsl(var(--background))" };

export function SeeSays({ name, mine, theirs }: { name: string; mine: Domain[]; theirs: Domain[] }) {
  const col = (title: string, ds: Domain[]) => (
    <div className="flex-1 min-w-[140px]">
      <h3 className="font-display text-lg">{title}</h3>
      <ol className="mt-1 list-decimal list-inside">{ds.map((d) => <li key={d}>{WIRING_WRITEUPS[d].name}</li>)}</ol>
    </div>
  );
  return <div className="flex flex-wrap gap-6 mt-3" data-v2="see-says">{col(KID_TURN.youSee, mine)}{col(fill(KID_TURN.kidSays, { name }), theirs)}</div>;
}

export default function WiredKidTurn({ token, childId, name, mine, done }: {
  token: string; childId: string; name: string; mine: Domain[]; done: { top3: Domain[] } | null;
}) {
  const [theirs, setTheirs] = useState<Domain[] | null>(done?.top3 ?? null);
  const [bank, setBank] = useState<KidBank | null>(null);
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  if (gone) return null;
  const box = (c: React.ReactNode) => (
    <section className="mt-8 rounded-md p-5" style={{ backgroundColor: "hsl(var(--eden-cream))" }} data-v2="kid-turn" aria-live="polite">{c}</section>
  );
  if (theirs) return box(<SeeSays name={name} mine={mine} theirs={theirs} />);

  async function open() {
    setError(null);
    setBusy(true);
    try {
      const { status, data } = await kidTurn({ action: "bank", token, child_id: childId });
      if (status === 409 || status === 404) return setGone(true);
      if (status !== 200) throw new Error(String(status));
      setBank(data as unknown as KidBank);
      setStartedAt(new Date().toISOString());
      setI(0);
    } catch (err) {
      if (err instanceof WiredDark) return setGone(true);
      setError(fill(KID_TURN_DRAFT.couldNotSave, { name }));
    } finally {
      setBusy(false);
    }
  }

  async function submit(all: Record<string, string>) {
    setBusy(true);
    setError(null);
    try {
      const { status, data } = await kidTurn({ action: "submit", token, child_id: childId, picks: all, started_at: startedAt });
      const top3 = (data as { top3?: Domain[] }).top3;
      if (status === 200 && top3) return setTheirs(top3);
      if (status === 409) return setGone(true);
      throw new Error(String(status));
    } catch {
      setError(fill(KID_TURN_DRAFT.couldNotSave, { name }));
    } finally {
      setBusy(false);
    }
  }

  if (!bank) {
    return box(<>
      <button type="button" className={btn} style={forest} disabled={busy} onClick={open}>{fill(KID_TURN.button, { name })}</button>
      <p className="mt-3 text-sm">{fill(KID_PRIVACY_LINE, { name })}</p>
      {error && <p className="text-sm mt-3" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>}
    </>);
  }

  const r = bank.rounds[i];
  const last = i + 1 === bank.rounds.length;
  return box(<>
    {i === 0 && <p className="mb-3">{fill(KID_TURN_DRAFT.intro, { name })}</p>}
    <p className="font-body text-xs text-muted-foreground mb-2">{i + 1} of {bank.rounds.length}</p>
    <h2 className="font-display text-xl">{bank.prompt}</h2>
    {r.options.map((o) => (
      <button key={o.id} type="button" className={choice} style={choiceStyle} disabled={busy}
        onClick={() => {
          const next = { ...picks, [r.id]: o.id };
          setPicks(next);
          if (last) void submit(next);
          else setI(i + 1);
        }}>{o.text}</button>
    ))}
    {i > 0 && !busy && <button type="button" className="text-sm underline mt-4" onClick={() => setI(i - 1)}>Back</button>}
    {error && <>
      <p className="text-sm mt-3" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>
      <button type="button" className={`${btn} mt-3`} style={forest} disabled={busy} onClick={() => void submit(picks)}>{V2.tryAgain}</button>
    </>}
  </>);
}
