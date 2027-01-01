// Fearfully & Wonderfully Wired, W12: /wired/pilot (spec section 13, answer 33). DARK: wired-pilot answers
// pilot_closed until Camila approves the pilot launch (WIRED_PILOT_OPEN), so a visitor sees one plain line.
//   - A selected tester (her results token on this device): her ladder, the next survey, the 30-day retake.
//   - Everyone else: the approved application, or, since the public launch (wired-pilot answers applications_closed),
//     her approved closed line + "Take the quiz" (PILOT_CLOSED_COPY).
// Copy: web/lib/wiredPilotCopy.ts (approved, word for word) + the quiz's approved approach list and bank text.
// No child data reaches analytics: the page sends answers only to wired-pilot. client:only.

import { useEffect, useMemo, useRef, useState } from "react";
import { getBank, pilot, RESULTS_KEY, savedResultsToken, WiredDark, writeStore } from "../../lib/wiredApi";
import { FAMILY_QUESTIONS, LINK_SCOPE } from "../../lib/wiredCopy";
import { CHAPTERS_COPY, PICKED_COPY, PILOT, PILOT_CLOSED_COPY, PILOT_RESEND_COPY, pilotThanks, SURVEYS, type Q } from "../../lib/wiredPilotCopy";
import { WIRING_WRITEUPS } from "../../lib/wiredWriteups";
import WiredNotOpen from "./WiredNotOpen";
import WiredMoment, { type MomentAnswer } from "./WiredMoment";
import WiredV2Steps from "./WiredV2Steps";

const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
const GRADES: [number, string][] = [[0, "K"], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as [number, string])];
const setForGrade = (g: number) => (g <= 2 ? "k2" : g <= 5 ? "g3_5" : g <= 8 ? "g6_8" : "g9_12");
const btn = "inline-flex items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-6 py-3 rounded-md";
const forest = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const field = "w-full rounded-md border px-3 py-3 text-base bg-background mt-1";
const fs = { borderColor: "hsl(var(--eden-gold) / 0.5)" };
const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3";
const choiceStyle = (on: boolean) => ({ borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: on ? "hsl(var(--eden-cream))" : "transparent" });
const APPROACH = FAMILY_QUESTIONS.find((q) => q.key === "approach")!;

interface Status { selected: boolean; applications_closed?: boolean; child?: { id: string; nickname: string; grade: number } | null; next?: string; opens_at?: string | null; retake_needed?: boolean; chapters?: (1 | 4)[]; survey_on_family_link?: boolean }
interface PublicBank { version: string; answering?: "most_least"; instructions: string; frequency_stem: string; scale: { labels: string[] }; scenarios: { id: string; prompt: string; options: { id: string; text: string }[] }[]; frequency: { id: string; text: string }[] }

function ApplyClosed() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"form" | "sending" | "done">("form");
  const [err, setErr] = useState<string | null>(null);
  async function resend() {
    setErr(null); setState("sending");
    try {
      const { status } = await pilot({ action: "resend", email });
      if (status === 200) return setState("done");
      setErr(status === 429 ? "Please try again a little later." : status === 400 ? PILOT_RESEND_COPY.badEmail : PILOT_RESEND_COPY.error);
    } catch {
      setErr(PILOT_RESEND_COPY.error);
    }
    setState("form");
  }
  return (
    <>
      <p className="text-lg mb-6" role="status">{PILOT_CLOSED_COPY.line}</p>
      <a href={PILOT_CLOSED_COPY.href} className={btn} style={forest}>{PILOT_CLOSED_COPY.button}</a>
      <div className="mt-10 pt-6 border-t" style={fs}>
        <p className="mb-2">{PILOT_RESEND_COPY.ask}</p>
        {state === "done" ? <p role="status">{PILOT_RESEND_COPY.done}</p> : (
          <>
            <label htmlFor="p-resend" className="block text-sm">{PILOT_RESEND_COPY.label}</label>
            <input id="p-resend" type="email" autoComplete="email" className={field} style={fs} value={email} onChange={(e) => setEmail(e.target.value)} />
            {err && <p className="mt-2 text-sm" role="alert">{err}</p>}
            <button type="button" className={`${btn} mt-3 border`} style={fs} disabled={!email.trim() || state === "sending"} onClick={() => void resend()}>{PILOT_RESEND_COPY.button}</button>
          </>
        )}
      </div>
    </>
  );
}

function Apply() {
  const [f, setF] = useState<Record<string, string>>({ kids: "1" });
  const [kids, setKids] = useState<{ nickname: string; grade: string }[]>([{ nickname: "", grade: "" }]);
  const [commit, setCommit] = useState(false);
  const [state, setState] = useState<"form" | "sending" | "done" | "closed">("form");
  const [err, setErr] = useState<string | null>(null);
  // Picked on the spot (2026-12-12): her quiz link goes to this address, never to this screen.
  const [picked, setPicked] = useState<false | "now" | "earlier">(false);
  const n = f.kids === "5plus" ? 5 : Number(f.kids || 1);
  useEffect(() => setKids((k) => Array.from({ length: n }, (_, i) => k[i] ?? { nickname: "", grade: "" })), [n]);
  const set = (k: string, v: string) => setF({ ...f, [k]: v });

  async function send() {
    setErr(null); setState("sending");
    try {
      const attribution: Record<string, string> = {};
      try { const q = new URLSearchParams(window.location.search); for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content"]) { const v = q.get(k); if (v) attribution[k] = v.slice(0, 100); } } catch { /* none */ }
      const { status, data } = await pilot({
        action: "apply", email: f.email, first_name: f.first_name, state: f.state, years: f.years, kids: f.kids, approach: f.approach, heard: f.heard,
        children: kids.map((k) => ({ nickname: k.nickname, grade: Number(k.grade) })), commitment: commit, attribution,
      });
      if (status === 200) {
        const d = data as { picked?: boolean; sent_earlier?: boolean; applications_closed?: boolean };
        if (d.applications_closed === true) return setState("closed");
        setPicked(d.picked !== true ? false : d.sent_earlier === true ? "earlier" : "now");
        return setState("done");
      }
      setErr(status === 400 ? "Please check the highlighted answers and try again." : status === 429 ? "Please try again a little later." : "We could not send your application. Please try again.");
    } catch (e) {
      setErr(e instanceof WiredDark ? "This page isn't open yet." : "We could not send your application. Please try again.");
    }
    setState("form");
  }

  if (state === "closed") return <ApplyClosed />;
  if (state === "done" && picked) {
    return (
      <>
        <p className="text-lg mb-4 break-words" role="status">{(picked === "earlier" ? PICKED_COPY.lineEarlier : PICKED_COPY.line).replace("[email]", () => (f.email ?? "").trim())}</p>
        <p className="mb-4">{PICKED_COPY.time}</p>
        <p className="mb-6">{picked === "earlier" ? PICKED_COPY.missingEarlier : PICKED_COPY.missing}</p>
        <p className="text-xs">{PILOT.smallPrint}</p>
      </>
    );
  }
  if (state === "done") return <><p className="text-lg">{pilotThanks()}</p><p className="text-xs mt-3">{PILOT.smallPrint}</p></>;
  const ready = f.first_name && f.email && f.state && f.years && f.kids && f.approach && f.heard && commit && kids.every((k) => k.nickname.trim() && k.grade !== "");
  return (
    <>
      <h1 className="font-display text-3xl mb-4">{PILOT.heading}</h1>
      <p className="mb-3">{PILOT.intro}</p>
      <p className="mb-3">{PILOT.get}</p>
      <p className="mb-3">{PILOT.ask}</p>
      <p className="mb-6">{PILOT.pick}</p>
      <div className="grid gap-4">
        <label className="text-sm">{PILOT.firstName}<input id="p-first" className={field} style={fs} maxLength={60} value={f.first_name ?? ""} onChange={(e) => set("first_name", e.target.value)} /></label>
        <label className="text-sm">{PILOT.email}<input id="p-email" type="email" className={field} style={fs} maxLength={254} value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} /></label>
        <label className="text-sm">{PILOT.state}<select id="p-state" className={field} style={fs} value={f.state ?? ""} onChange={(e) => set("state", e.target.value)}><option value="" />{STATES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label className="text-sm">{PILOT.years.q}<select id="p-years" className={field} style={fs} value={f.years ?? ""} onChange={(e) => set("years", e.target.value)}><option value="" />{PILOT.years.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-sm">{PILOT.kids.q}<select id="p-kids" className={field} style={fs} value={f.kids} onChange={(e) => set("kids", e.target.value)}>{PILOT.kids.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <fieldset className="text-sm"><legend>{PILOT.eachChild}</legend>
          {kids.map((k, i) => (
            <div key={i} className="grid grid-cols-[1fr_7rem] gap-3 mt-2">
              <input id={`p-nick-${i}`} aria-label={`Child ${i + 1} nickname`} className={field} style={fs} maxLength={40} value={k.nickname} onChange={(e) => setKids(kids.map((x, j) => (j === i ? { ...x, nickname: e.target.value } : x)))} />
              <select id={`p-grade-${i}`} aria-label={`Child ${i + 1} grade`} className={field} style={fs} value={k.grade} onChange={(e) => setKids(kids.map((x, j) => (j === i ? { ...x, grade: e.target.value } : x)))}><option value="" />{GRADES.map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select>
            </div>
          ))}
        </fieldset>
        <label className="text-sm">{PILOT.approachQ}<select id="p-approach" className={field} style={fs} value={f.approach ?? ""} onChange={(e) => set("approach", e.target.value)}><option value="" />{APPROACH.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-sm">{PILOT.heard.q}<select id="p-heard" className={field} style={fs} value={f.heard ?? ""} onChange={(e) => set("heard", e.target.value)}><option value="" />{PILOT.heard.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="flex gap-2 text-sm"><input id="p-commit" type="checkbox" checked={commit} onChange={(e) => setCommit(e.target.checked)} />{PILOT.commitment}</label>
        <div><button type="button" className={btn} style={forest} disabled={!ready || state === "sending"} onClick={send}>{PILOT.button}</button></div>
        {err && <p className="text-sm" role="alert">{err}</p>}
        <p className="text-xs">{PILOT.smallPrint}</p>
      </div>
    </>
  );
}

// The approved survey copy writes a write-in line as "Something else: ____" (the underscores ARE the box on paper). On
// screen the text box sits right under the label, so the literal underscores are dropped there (NP nit on live #973,
// 2026-12-18). Display only: the copy in wiredPilotCopy.ts stays word for word as approved.
const blankOff = (label: string) => label.replace(/\s*_{2,}\s*$/, "");

function SurveyForm({ kind, nickname, top3, onSubmit }: { kind: keyof typeof SURVEYS; nickname: string; top3: string[]; onSubmit: (a: Record<string, unknown>) => Promise<void> }) {
  const s = SURVEYS[kind];
  const [a, setA] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  // A second tap can land before the disabled button re-renders (12/22: two Survey 1 sends 4 ms apart). The ref blocks it at once.
  const sending = useRef(false);
  const fill = (t: string, w?: string) => t.replace(/\[Nickname\]/g, nickname).replace(/\[Wiring\]/g, w ?? "");
  // A follow-up shows only after one of its trigger answers; if she changes that answer, its own answer is not sent.
  const shown = (q: Q, cur: Record<string, unknown>) => !("showIf" in q && q.showIf) || q.showIf.anyOf.includes(cur[q.showIf.key] as string);
  const visibleAnswers = () => Object.fromEntries(Object.entries(a).filter(([k]) => { const q = s.questions.find((x) => x.key === k); return !q || shown(q, a); }));
  const one = (q: Q, opts: string[], key = q.key) => opts.map((o, i) => (
    <button key={o} type="button" className={choice} style={choiceStyle(a[key] === (q.kind === "scale7" ? i + 1 : o))}
      aria-pressed={a[key] === (q.kind === "scale7" ? i + 1 : o)}
      onClick={() => setA({ ...a, [key]: q.kind === "scale7" ? i + 1 : o })}>{o}</button>
  ));
  return (
    <section>
      <h2 className="font-display text-2xl mb-2">{s.title}</h2>
      <p className="text-sm italic mb-3">{PILOT.everySurvey}</p>
      {s.top && <p className="mb-4">{s.top}</p>}
      {s.questions.filter((q) => shown(q, a)).map((q) => (
        <div key={q.key} className="mt-6">
          {/* The question line names its typing box or answer group for screen readers, and each answer button says whether it
              is picked (aria-labelledby / role="group" / aria-pressed; 2026-12-19, no visible change: the buttons are full-width
              blocks, so the plain wrapper does not move them). */}
          {q.kind !== "perWiring" && <p id={`q-${q.key}`} className="font-semibold">{fill(q.kind === "text" ? blankOff(q.label) : q.label)}</p>}
          {q.kind === "text" && <textarea id={`s-${q.key}`} aria-labelledby={`q-${q.key}`} className={field} style={fs} maxLength={600} value={(a[q.key] as string) ?? ""} onChange={(e) => setA({ ...a, [q.key]: e.target.value })} />}
          {(q.kind === "choice" || q.kind === "scale7") && <div role="group" aria-labelledby={`q-${q.key}`}>{one(q, q.options)}</div>}
          {q.kind === "multi" && <div role="group" aria-labelledby={`q-${q.key}`}>{q.options.map((o) => {
            const cur = (a[q.key] as string[]) ?? [];
            const on = cur.includes(o);
            return <button key={o} type="button" className={choice} style={choiceStyle(on)} aria-pressed={on} onClick={() => setA({ ...a, [q.key]: on ? cur.filter((x) => x !== o) : [...cur, o] })}>{fill(o)}</button>;
          })}</div>}
          {q.kind === "perWiring" && top3.map((w) => (
            <div key={w} className="mt-4" role="group" aria-labelledby={`q-${q.key}-${w}`}><p id={`q-${q.key}-${w}`} className="font-semibold">{fill(q.label, w)}</p>{one(q, q.options, `each_${w}`)}</div>
          ))}
        </div>
      ))}
      <button type="button" className={`${btn} mt-8`} style={forest} disabled={busy} onClick={async () => { if (sending.current) return; sending.current = true; setBusy(true); try { await onSubmit(visibleAnswers()); } finally { sending.current = false; setBusy(false); } }}>Send</button>
    </section>
  );
}

// v2 (12/9): a v2 bank takes two taps per moment, then the tie-breaker + portrait steps (WiredV2Steps), like the quiz.
function Retake({ grade, nickname, onSubmit }: { grade: number; nickname: string; onSubmit: (bank: string, answers: unknown, startedAt: string) => Promise<void> }) {
  const [bank, setBank] = useState<PublicBank | null>(null);
  const [i, setI] = useState(0);
  const [part, setPart] = useState<"s" | "f" | "v2">("s");
  const [sc, setSc] = useState<Record<string, MomentAnswer>>({});
  const [fq, setFq] = useState<Record<string, number>>({});
  const [startedAt] = useState(() => new Date().toISOString());
  useEffect(() => { getBank(setForGrade(grade)).then(({ data }) => setBank(data as unknown as PublicBank)).catch(() => {}); }, [grade]);
  if (!bank) return <p>Loading...</p>;
  const v2 = bank.answering === "most_least";
  if (part === "s") {
    const s = bank.scenarios[i];
    return <>{i === 0 && <p className="mb-4">{bank.instructions}</p>}<p className="text-xs mb-2">{i + 1} of {bank.scenarios.length}</p><h2 className="font-display text-xl">{s.prompt}</h2>
      <WiredMoment key={s.id} moment={s} value={sc[s.id]} mostLeast={v2} name={nickname} onAnswer={(a) => { setSc({ ...sc, [s.id]: a }); if (i + 1 < bank.scenarios.length) setI(i + 1); else { setI(0); setPart("f"); } }} /></>;
  }
  if (part === "v2") {
    return <WiredV2Steps bankVersion={bank.version} answers={{ scenarios: sc, frequency: fq }} name={nickname}
      onDone={(x) => void onSubmit(bank.version, { scenarios: sc, frequency: fq, ...x }, startedAt)} />;
  }
  const f = bank.frequency[i];
  return <><p className="text-xs mb-2">{i + 1} of {bank.frequency.length}</p><p className="text-sm">{bank.frequency_stem}</p><h2 className="font-display text-xl">{f.text}</h2>
    {bank.scale.labels.map((l, k) => <button key={l} type="button" className={choice} style={choiceStyle(fq[f.id] === k + 1)} onClick={() => { const next = { ...fq, [f.id]: k + 1 }; setFq(next); if (i + 1 < bank.frequency.length) setI(i + 1); else if (v2) setPart("v2"); else void onSubmit(bank.version, { scenarios: sc, frequency: next }, startedAt); }}>{l}</button>)}</>;
}

/** The chapter-ready email links here as ?t=<her results token>: kept on this device like the results page does,
 *  and removed from the address bar at once (the page loads no third-party tags either). */
function takeToken(): string | null {
  try {
    const url = new URL(window.location.href);
    const t = url.searchParams.get("t");
    if (t) {
      writeStore(RESULTS_KEY, t);
      url.searchParams.delete("t");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      return t;
    }
  } catch { /* fall through */ }
  return savedResultsToken();
}

/** One button per unlocked chapter; each tap asks wired-pilot for a fresh 1-hour link (private storage). */
function Chapters({ token, chapters }: { token: string; chapters: (1 | 4)[] }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!chapters.length) return null;
  async function open(n: 1 | 4) {
    setBusy(n); setErr(null);
    // Open the tab inside the tap (pop-up blockers), then point it at the signed link.
    const tab = window.open("", "_blank");
    try {
      const { status, data } = await pilot({ action: "chapter", token, n });
      const url = (data as { url?: string }).url;
      if (status === 200 && url) { if (tab) tab.location.href = url; else window.location.href = url; }
      else { tab?.close(); setErr("We could not open the chapter. Please try again."); }
    } catch { tab?.close(); setErr("We could not open the chapter. Please try again."); }
    setBusy(null);
  }
  return (
    <section className="mb-8 border rounded-md p-4" style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}>
      <h2 className="font-display text-xl mb-2">{CHAPTERS_COPY.heading}</h2>
      <p className="mb-4">{CHAPTERS_COPY.line}</p>
      <div className="flex flex-col gap-3 items-start">
        {chapters.map((n) => (
          <button key={n} type="button" className={btn} style={forest} disabled={busy !== null} onClick={() => void open(n)}>{CHAPTERS_COPY.button[n]}</button>
        ))}
      </div>
      {err && <p className="text-sm mt-3" role="alert">{err}</p>}
    </section>
  );
}

export default function WiredPilot() {
  const [token] = useState(() => takeToken());
  const [status, setStatus] = useState<Status | null>(null);
  const [view, setView] = useState<"loading" | "apply" | "full" | "tester" | "closed">("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [top3, setTop3] = useState<string[]>([]);

  async function load() {
    try {
      let deleted = false;
      if (token) {
        // No answer for this link (404): the page is closed, OR her family was deleted. Asked again below without the
        // link, to tell which.
        const got = await pilot({ action: "status", token }).catch((e) => { if (e instanceof WiredDark) return null; throw e; });
        const mine = got?.data as unknown as Status | undefined;
        if (got?.status === 200 && mine?.selected) { setStatus(mine); return setView("tester"); }
        if (got?.status === 200 && mine?.applications_closed) return setView("full");
        if (got && got.status !== 404) return setView("apply");
        deleted = got === null;
      }
      const { status: st, data } = await pilot({ action: "status", token: "" });
      if (st === 404) return setView("closed");
      if (st === 200 && (data as unknown as Status).applications_closed) return setView("full");
      // Forget her saved link ONLY on the exact pair a deleted family gives: not_found with it, "no link" (401) without.
      if (deleted && st === 401 && savedResultsToken() === token) writeStore(RESULTS_KEY, null);
      setView("apply");
    } catch (e) {
      setView(e instanceof WiredDark ? "closed" : "apply");
    }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    // Survey 2 asks about each of her child's top 3 wirings, by name.
    if (!token || !status?.child) return;
    import("../../lib/wiredApi").then(({ getResults }) => getResults(token, status.child!.id)).then(({ data }) => {
      const c = ((data as { children?: { top3?: string[] }[] }).children ?? [])[0];
      setTop3((c?.top3 ?? []).map((d) => WIRING_WRITEUPS[d as keyof typeof WIRING_WRITEUPS]?.name ?? d));
    }).catch(() => {});
  }, [token, status?.child?.id]);

  const card = (c: React.ReactNode) => <div className="max-w-xl mx-auto px-4 py-8 font-body" style={{ color: "hsl(var(--eden-bark))" }}>{c}</div>;
  const child = status?.child;
  const opens = useMemo(() => (status?.opens_at ? new Date(status.opens_at).toLocaleDateString() : null), [status?.opens_at]);
  if (view === "loading") return card(<p>Loading...</p>);
  if (view === "closed") return <WiredNotOpen />;
  if (view === "apply") return card(<Apply />);
  if (view === "full") return card(<ApplyClosed />);
  if (!child) return card(<p><a className="underline" href="/wired">Take the quiz</a> for one of your children first, on this device.</p>);
  const gifts = token && status?.chapters?.length ? <Chapters token={token} chapters={status.chapters} /> : null;
  if (msg) return card(<>{gifts}<p className="text-lg">{msg}</p></>);
  if (status?.next === "done") return card(<>{gifts}<p className="text-lg">Thank you! You've finished every step.</p></>);
  if (opens) return card(<>{gifts}<p>Your next step opens on {opens}.</p></>);
  // 2026-12-23: a one-child link for a child who is not the family's survey child. Survey 1 is on the family link
  // (email 1), so no form here: a send would be refused. The approved one-child-link line (12/15) points her there.
  if (status?.next === "ux" && status.survey_on_family_link) return card(<>{gifts}<p className="text-lg">{LINK_SCOPE.allChildrenByEmail}</p></>);
  const next = status!.next as keyof typeof SURVEYS;
  if (next === "retake" && status?.retake_needed) {
    return card(<>{gifts}<Retake grade={child.grade} nickname={child.nickname} onSubmit={async (bank, answers, startedAt) => {
      const { status: st } = await pilot({ action: "retake", token, child_id: child.id, bank_version: bank, answers, started_at: startedAt });
      if (st === 200) await load(); else setMsg("We could not save your answers. Please try again.");
    }} /></>);
  }
  return card(<>{gifts}<SurveyForm kind={next} nickname={child.nickname} top3={top3} onSubmit={async (answers) => {
    const { status: st } = await pilot({ action: "survey", token, child_id: child.id, kind: next, answers });
    if (st === 200) { setMsg(null); await load(); } else setMsg("We could not save your answers. Please check the required questions and try again.");
  }} /></>);
}
