// Fearfully & Wonderfully Wired: the quiz itself on /wired (W4; spec 7.1).
// welcome -> child (nickname + grade + which school year) -> 12 moments -> 9 how-often items -> 6 family questions
// -> ranking (tap in order, skippable) -> [v2: tie-breaker round + "Which one sounds most like ...?"] -> email
// -> wired-submit -> /wired/results.
//
// v2 (2026-12-09, Wired_Quiz_v2_Redesign.md): a bank with answering 'most_least' takes two taps per moment
// (WiredMoment), then WiredV2Steps asks wired-next for the tie-breaker and portrait steps. started_at (when she
// pressed the welcome button) goes with the submit so quiz length can be measured.
//
// "Which school year are you choosing curriculum for?" (approved 2026-11-22) sits right under the grade. It is
// optional: a choice is sent as family_answers.plan_year ('this' | 'next'); skipped sends nothing (= this school
// year). The question set still follows the grade; the server moves the matches and the coming-soon line to the
// planning grade (supabase/functions/_shared/wired-match.ts planningGrade).
//
// Rules kept: questions come from wired-bank with no scoring keys; scoring happens on the server
// only; no child data goes to analytics (rule 7: the only event is "wired_start", with no child
// detail); answers stay in memory until submit; if saving fails the page says so (approved line).
// 2026-12-18 (Camila, NP chat, "Both fixes"): while she answers, the quiz is ALSO kept on her device (web/lib/wiredDraft.ts,
// localStorage only, never sent, no email), so a mom who leaves mid-quiz gets "Welcome back! ..." with Pick up / Start
// over (RESUME, approved words). Cleared when the quiz is saved or she starts over. Never for the July retake.
// Copy: web/lib/wiredCopy.ts (approved, word for word, incl. the welcome screen and child step
// approved 2026-11-19 2:19 PM CT) + the bank's own approved text.
// client:only (reads localStorage and the address bar).
//
// retake (the private /wired/retake page, spec 7.5): the July link's ?r= is moved to sessionStorage and off the
// address bar at once, wired-retake resolves it, and the child step opens with the nickname (fixed: it is that
// child), the assumed grade (she confirms or fixes it before the questions, so the set follows her answer) and
// her email filled in. The submit carries the child's id, so wired_submit binds the retest to that child (one
// free retest a year). A link that is expired, already used this year or not for a due child gives the plain
// quiz. If she enters a different email, the quiz is saved the plain way (by nickname under that email).

import { useEffect, useMemo, useState } from "react";
import { trackCta } from "@/lib/trackCta";
import { getBank, getRetake, keepResultsToken, RETAKE_KEY, submitQuiz, WiredDark } from "../../lib/wiredApi";
import { FAMILY_INTRO, FAMILY_QUESTIONS, LINK_SCOPE, LINK_SCOPE_PREVIOUS_YEAR, RANKING, RESULTS, RESUME, SCREENS, fill } from "../../lib/wiredCopy";
import { goToPilot } from "../../lib/wiredGoToPilot";
import { clearDraft, DRAFT_STEPS, type DraftStep, loadDraft, type QuizDraft, saveDraft } from "../../lib/wiredDraft";
import WiredNotOpen from "./WiredNotOpen";
import WiredMoment, { type MomentAnswer } from "./WiredMoment";
import WiredV2Steps, { type V2Extra } from "./WiredV2Steps";

type Step = "checking" | "resume" | "welcome" | "child" | "scenario" | "frequency" | "family" | "ranking" | "v2" | "email" | "saving" | "saved_later" | "already" | "dark" | "error";

interface PublicBank {
  version: string;
  answering?: "most_least";
  instructions: string;
  frequency_stem: string;
  scale: { points: number; labels: string[] };
  scenarios: { id: string; prompt: string; options: { id: string; text: string }[] }[];
  frequency: { id: string; text: string }[];
}

const GRADES: [number, string][] = [[0, "K"], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as [number, string])];
const setForGrade = (g: number) => (g <= 2 ? "k2" : g <= 5 ? "g3_5" : g <= 8 ? "g6_8" : "g9_12");

const btn = "inline-flex items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-6 py-3 rounded-md transition-opacity hover:opacity-90";
const forest = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };
const choice = "w-full text-left font-body text-base rounded-md border px-4 py-3 mt-3 transition-colors";
const choiceStyle = (on: boolean) => ({ borderColor: "hsl(var(--eden-gold) / 0.6)", backgroundColor: on ? "hsl(var(--eden-cream))" : "transparent" });

/** The July link's ?r=: kept for this tab only and removed from the address bar before anything reads it. */
function takeRetake(): string | null {
  try {
    const url = new URL(window.location.href);
    const r = url.searchParams.get("r");
    if (r) {
      try { window.sessionStorage.setItem(RETAKE_KEY, r); } catch { /* memory only */ }
      url.searchParams.delete("r");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      return r;
    }
  } catch { /* fall through */ }
  try { return window.sessionStorage.getItem(RETAKE_KEY); } catch { return null; }
}

function attribution(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const q = new URLSearchParams(window.location.search);
    for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
      const v = q.get(k);
      if (v) out[k] = v.slice(0, 100);
    }
    const p = q.get("p");
    if (p) out.placement = p.slice(0, 100);
    out.landing_path = window.location.pathname;
  } catch {
    /* no attribution */
  }
  return out;
}

export default function WiredQuiz({ retake = false }: { retake?: boolean } = {}) {
  const [step, setStep] = useState<Step>("checking");
  const [childId, setChildId] = useState<string | null>(null);
  const [nickname, setNickname] = useState("");
  const [grade, setGrade] = useState<number | null>(null);
  const [planYear, setPlanYear] = useState<"this" | "next" | null>(null);
  const [bank, setBank] = useState<PublicBank | null>(null);
  const [i, setI] = useState(0);
  const [scenarios, setScenarios] = useState<Record<string, MomentAnswer>>({});
  const [extra, setExtra] = useState<V2Extra>({});
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<Record<string, number>>({});
  const [family, setFamily] = useState<Record<string, string>>({});
  const [ranking, setRanking] = useState<string[]>([]);
  const [skippedRanking, setSkippedRanking] = useState(false);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A repeat for a child from an EARLIER school year (wired-submit this_year: false): the line without "this school year".
  const [earlierYear, setEarlierYear] = useState(false);
  const [draft, setDraft] = useState<QuizDraft | null>(null);
  const name = nickname.trim() || "your child";
  const oneChild = family.kids === "1";
  const rankOptions = useMemo(() => RANKING.options.filter(([code]) => !(oneChild && code === "siblings")), [oneChild]);

  // Dark until launch: a visitor who reaches /wired before it opens goes to the tester sign-up, not the
  // welcome screen. One light request (the K-2 questions, cached 5 minutes by wired-bank).
  useEffect(() => {
    const r = retake ? takeRetake() : null;
    if (r) {
      getRetake(r)
        .then(({ status, data }) => {
          if (status === 200 && data.child_id && data.nickname && typeof data.grade === "number") {
            setChildId(data.child_id);
            setNickname(data.nickname);
            setGrade(data.grade);
            if (data.email) setEmail(data.email);
          }
          setStep("welcome");
        })
        .catch((err) => setStep(err instanceof WiredDark ? "dark" : "welcome"));
      return;
    }
    getBank("k2")
      .then(() => {
        const d = retake ? null : loadDraft(); // the July retake (its link or its page) never offers the resume
        if (d) { setDraft(d); setStep("resume"); } else setStep("welcome");
      })
      .catch((err) => setStep(err instanceof WiredDark ? "dark" : "welcome"));
  }, [retake]);

  // Until the quiz opens to everyone, a dark /wired goes to the tester sign-up with the same query string (Camila
  // 2026-12-21, NP chat, "Everyone on /wired"): the printed book's QR code lands here. Never the July retake.
  useEffect(() => {
    if (step === "dark" && !retake) goToPilot();
  }, [step, retake]);

  // Keep the unfinished quiz on her device at every answer (never the email; never the July retake).
  useEffect(() => {
    if (retake || !bank || grade === null || !(DRAFT_STEPS as readonly string[]).includes(step)) return;
    saveDraft({
      step: step as DraftStep, i, nickname: nickname.trim(), grade, plan_year: planYear, bank_set: setForGrade(grade),
      bank_version: bank.version, scenarios, frequency, family, ranking, skipped_ranking: skippedRanking, started_at: startedAt,
    });
  }, [retake, bank, step, i, nickname, grade, planYear, scenarios, frequency, family, ranking, skippedRanking, startedAt]);

  async function pickUp() {
    const d = draft;
    if (!d) return setStep("welcome");
    try {
      const { status, data } = await getBank(d.bank_set);
      // A busy or failing server is not a reason to lose her answers: say so, keep the draft, let her try again.
      if (status !== 200) return setError("We could not load the questions. Please check your connection and try again.");
      const b = data as unknown as PublicBank;
      // The question set changed since she started: her answers no longer fit it, so she starts over.
      if (b.version !== d.bank_version) { clearDraft(); setDraft(null); return setStep("welcome"); }
      setBank(b);
      setNickname(d.nickname); setGrade(d.grade); setPlanYear(d.plan_year);
      setScenarios(d.scenarios as Record<string, MomentAnswer>); setFrequency(d.frequency); setFamily(d.family);
      setRanking(d.ranking); setSkippedRanking(d.skipped_ranking); setStartedAt(d.started_at);
      // The v2 tie-breaker/portrait answers are not kept, so a v2 draft saved at the email step goes back to that step.
      const step: DraftStep = d.step === "email" && b.answering === "most_least" ? "v2" : d.step;
      // Hold i inside the step (a later release could have fewer family questions or moments).
      const max = step === "scenario" ? b.scenarios.length : step === "frequency" ? b.frequency.length : step === "family" ? FAMILY_QUESTIONS.length : 1;
      setI(d.i < max ? d.i : 0);
      setStep(step);
    } catch (err) {
      if (err instanceof WiredDark) return setStep("dark");
      setError("We could not load the questions. Please check your connection and try again.");
    }
  }

  function startOver() {
    clearDraft();
    setDraft(null);
    setError(null);
    setStep("welcome");
  }

  async function start() {
    trackCta("wired_start");
    setStartedAt(new Date().toISOString());
    setStep("child");
  }

  async function loadQuestions() {
    if (grade === null || !nickname.trim()) return;
    setError(null);
    try {
      const { status, data } = await getBank(setForGrade(grade));
      if (status !== 200) throw new Error("bank");
      setBank(data as unknown as PublicBank);
      setI(0);
      setStep("scenario");
    } catch (err) {
      if (err instanceof WiredDark) setStep("dark");
      else setError("We could not load the questions. Please check your connection and try again.");
    }
  }

  async function submit() {
    if (!bank) return;
    setStep("saving");
    setError(null);
    const rank = skippedRanking || ranking.length < rankOptions.length ? null : ranking;
    try {
      const payload = {
        email: email.trim(),
        first_name: firstName.trim() || null,
        child: { nickname: nickname.trim(), grade },
        bank_version: bank.version,
        answers: { scenarios, frequency, ...extra },
        started_at: startedAt,
        family_answers: planYear ? { ...family, plan_year: planYear } : family,
        ranking: rank,
        attribution: attribution(),
      };
      let { status, data } = await submitQuiz(childId ? { ...payload, child_id: childId } : payload);
      // A July retest under a different email than the link's: that child is not in this email's family, so save
      // it the plain way.
      if (childId && status === 404 && (data as { error?: string }).error === "unknown_child") ({ status, data } = await submitQuiz(payload));
      if (status === 200 || status === 409) { try { window.sessionStorage.removeItem(RETAKE_KEY); } catch { /* nothing kept */ } }
      // Saved (or already saved, or queued for the replay on a 502): the unfinished copy on her device goes.
      if (status === 200 || status === 409 || (status === 502 && (data as { saved?: boolean }).saved === true)) clearDraft();
      const token = (data as { token?: string }).token;
      if ((status === 200 || status === 409) && token) {
        keepResultsToken(token); // never replaces a family-wide link saved on this device
        // Open on the child just finished: with two or more children the page used to open on the oldest (2026-12-22).
        const done = (data as { child_id?: string | null }).child_id;
        window.location.assign(done ? `/wired/results#child=${done}` : "/wired/results");
        return;
      }
      // 2026-12-15 privacy fix: a repeat quiz sent without her own private link gets no link on screen; the server
      // emails her private link to the address instead. Nothing is saved on this device.
      if (status === 409) { setEarlierYear((data as { this_year?: boolean }).this_year === false); return setStep("already"); }
      if (status === 502) return setStep("saved_later");
      if (status === 429) {
        setError((data as { message?: string }).message ?? "Please try again a little later.");
        return setStep("email");
      }
      if (status === 400) {
        setError("Please check your email address and try again.");
        return setStep("email");
      }
      throw new Error(String(status));
    } catch (err) {
      if (err instanceof WiredDark) return setStep("dark");
      setError("We could not save your answers. Please check your connection and press the button again.");
      setStep("email");
    }
  }

  // v2: the tie-breaker + portrait steps come last, before the email step (spec item 5: "last screen").
  const afterRanking: Step = bank?.answering === "most_least" ? "v2" : "email";

  const card = (children: React.ReactNode) => (
    <div className="max-w-xl mx-auto px-4 py-8 font-body" style={{ color: "hsl(var(--eden-bark))" }}>{children}</div>
  );
  const progress = (n: number, of: number) => <p className="font-body text-xs text-muted-foreground mb-2">{n} of {of}</p>;

  if (step === "checking" || (step === "dark" && !retake)) return card(<p className="font-body text-base">Loading...</p>);
  if (step === "dark") return <WiredNotOpen />;
  if (step === "saved_later") return card(<p className="font-body text-base">{RESULTS.savingFailed}</p>);
  if (step === "already") {
    return card(<p className="font-body text-base" role="status" data-wired-already>
      {fill(earlierYear ? LINK_SCOPE_PREVIOUS_YEAR.alreadyHaveResults : LINK_SCOPE.alreadyHaveResults, { name: nickname.trim(), email: email.trim() })}
    </p>);
  }

  if (step === "resume" && draft) {
    return card(<>
      <p className="font-display text-2xl mb-6" role="status">{RESUME.line.replace("[Nickname]", () => draft.nickname)}</p>
      {error && <p className="text-sm mb-3" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className={btn} style={forest} onClick={pickUp}>{RESUME.pickUp}</button>
        <button type="button" className="text-sm underline" onClick={startOver}>{RESUME.startOver}</button>
      </div>
    </>);
  }

  if (step === "welcome") {
    return card(<>
      <h1 className="font-display text-3xl mb-3">{SCREENS.welcomeTitle}</h1>
      <p className="italic mb-4">{SCREENS.welcomeVerse}</p>
      <p className="mb-3">{SCREENS.welcomeBody}</p>
      <p className="mb-6">{SCREENS.welcomeNote}</p>
      <button type="button" className={btn} style={forest} onClick={start}>{SCREENS.welcomeButton}</button>
      <p className="text-xs text-muted-foreground mt-3">{SCREENS.welcomeSmall}</p>
    </>);
  }

  if (step === "child") {
    return card(<>
      <h1 className="font-display text-2xl mb-4">{SCREENS.childHeading}</h1>
      <label className="block text-sm mb-1" htmlFor="wired-nick">{SCREENS.nicknameLabel}</label>
      <input id="wired-nick" className="w-full rounded-md border px-3 py-3 text-base bg-background" maxLength={40} autoComplete="off"
        value={nickname} onChange={(e) => setNickname(e.target.value)} readOnly={!!childId} style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }} />
      <label className="block text-sm mt-4 mb-1" htmlFor="wired-grade">{SCREENS.gradeLabel}</label>
      <p className="text-xs text-muted-foreground mb-1">{SCREENS.gradeHelper}</p>
      <select id="wired-grade" className="w-full rounded-md border px-3 py-3 text-base bg-background" value={grade ?? ""}
        onChange={(e) => setGrade(e.target.value === "" ? null : Number(e.target.value))} style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }}>
        <option value="">Choose a grade</option>
        {GRADES.map(([g, label]) => <option key={g} value={g}>{label}</option>)}
      </select>
      <fieldset className="mt-4">
        <legend className="block text-sm mb-1">{SCREENS.planYearQuestion}</legend>
        {([["this", SCREENS.planYearThis], ["next", SCREENS.planYearNext]] as const).map(([code, label]) => (
          <label key={code} className={`${choice} flex items-center gap-3 cursor-pointer`} style={choiceStyle(planYear === code)}>
            <input type="radio" name="wired-plan-year" value={code} checked={planYear === code} onChange={() => setPlanYear(code)} />
            {label}
          </label>
        ))}
      </fieldset>
      {error && <p className="text-sm mt-3" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>}
      <button type="button" className={`${btn} mt-6`} style={forest} onClick={loadQuestions}>{SCREENS.next}</button>
    </>);
  }

  if (step === "scenario" && bank) {
    const s = bank.scenarios[i];
    return card(<>
      {i === 0 && <h2 className="font-display text-lg mb-2">{SCREENS.part1}</h2>}
      {i === 0 && <p className="mb-4">{bank.instructions}</p>}
      {progress(i + 1, bank.scenarios.length)}
      <h2 className="font-display text-xl">{s.prompt}</h2>
      <WiredMoment key={s.id} moment={s} value={scenarios[s.id]} mostLeast={bank.answering === "most_least"} name={name}
        onAnswer={(v) => {
          setScenarios({ ...scenarios, [s.id]: v });
          if (i + 1 < bank.scenarios.length) setI(i + 1);
          else { setI(0); setStep("frequency"); }
        }} />
      {i > 0 && <button type="button" className="text-sm underline mt-4" onClick={() => setI(i - 1)}>Back</button>}
    </>);
  }

  if (step === "frequency" && bank) {
    const f = bank.frequency[i];
    return card(<>
      {i === 0 && <h2 className="font-display text-lg mb-2">{SCREENS.part2}</h2>}
      {progress(i + 1, bank.frequency.length)}
      <p className="text-sm mb-1">{bank.frequency_stem}</p>
      <h2 className="font-display text-xl">{f.text}</h2>
      {bank.scale.labels.map((label, k) => (
        <button key={label} type="button" className={choice} style={choiceStyle(frequency[f.id] === k + 1)}
          onClick={() => {
            setFrequency({ ...frequency, [f.id]: k + 1 });
            if (i + 1 < bank.frequency.length) setI(i + 1);
            else { setI(0); setStep("family"); }
          }}>{label}</button>
      ))}
      <button type="button" className="text-sm underline mt-4" onClick={() => (i > 0 ? setI(i - 1) : (setI(bank.scenarios.length - 1), setStep("scenario")))}>Back</button>
    </>);
  }

  if (step === "family") {
    const q = FAMILY_QUESTIONS[i];
    return card(<>
      {i === 0 && <h2 className="font-display text-lg mb-2">{SCREENS.part3}</h2>}
      {i === 0 && <p className="mb-4">{FAMILY_INTRO}</p>}
      {progress(i + 1, FAMILY_QUESTIONS.length)}
      <h2 className="font-display text-xl">{q.question}</h2>
      {q.helper && <p className="text-sm text-muted-foreground mt-1">{q.helper}</p>}
      {q.options.map(([code, label]) => (
        <button key={code} type="button" className={choice} style={choiceStyle(family[q.key] === code)}
          onClick={() => {
            setFamily({ ...family, [q.key]: code });
            if (i + 1 < FAMILY_QUESTIONS.length) setI(i + 1);
            else setStep("ranking");
          }}>{label}</button>
      ))}
      <button type="button" className="text-sm underline mt-4" onClick={() => (i > 0 ? setI(i - 1) : (bank && setI(bank.frequency.length - 1), setStep("frequency")))}>Back</button>
    </>);
  }

  if (step === "ranking") {
    const done = ranking.length === rankOptions.length;
    return card(<>
      <h2 className="font-display text-xl">{RANKING.title}</h2>
      <p className="mt-1">{fill(RANKING.body, { name })}</p>
      {rankOptions.map(([code, label]) => {
        const pos = ranking.indexOf(code);
        return (
          <button key={code} type="button" className={choice} style={choiceStyle(pos >= 0)} disabled={pos >= 0}
            onClick={() => setRanking([...ranking, code])}>
            {pos >= 0 ? `${pos + 1}. ` : ""}{fill(label, { name })}
          </button>
        );
      })}
      {done && <p className="text-sm mt-3">{RANKING.after}</p>}
      <div className="flex flex-wrap gap-3 mt-5">
        {done && <button type="button" className={btn} style={forest} onClick={() => { setSkippedRanking(false); setStep(afterRanking); }}>{SCREENS.next}</button>}
        <button type="button" className="text-sm underline" onClick={() => setRanking([])}>{RANKING.startOver}</button>
        <button type="button" className="text-sm underline" onClick={() => { setSkippedRanking(true); setRanking([]); setStep(afterRanking); }}>{RANKING.skip}</button>
      </div>
      {!done && <p className="text-xs text-muted-foreground mt-3">{fill(RANKING.skipNote, { name })}</p>}
    </>);
  }

  if (step === "v2" && bank) {
    return card(<WiredV2Steps bankVersion={bank.version} answers={{ scenarios, frequency }} name={name}
      onDone={(x) => { setExtra(x); setStep("email"); }} onDark={() => setStep("dark")} />);
  }

  if (step === "email" || step === "saving") {
    return card(<>
      <h2 className="font-display text-xl mb-2">{fill(SCREENS.beforeEmail, { name })}</h2>
      <p className="mb-4">{RESULTS.emailStep}</p>
      <label className="block text-sm mb-1" htmlFor="wired-email">{RESULTS.emailLabel}</label>
      <input id="wired-email" type="email" inputMode="email" autoComplete="email" className="w-full rounded-md border px-3 py-3 text-base bg-background"
        value={email} onChange={(e) => setEmail(e.target.value)} style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }} />
      <label className="block text-sm mt-4 mb-1" htmlFor="wired-first">{RESULTS.firstNameLabel}</label>
      <input id="wired-first" autoComplete="given-name" className="w-full rounded-md border px-3 py-3 text-base bg-background" maxLength={60}
        value={firstName} onChange={(e) => setFirstName(e.target.value)} style={{ borderColor: "hsl(var(--eden-gold) / 0.5)" }} />
      <p className="text-xs text-muted-foreground mt-3">{fill(RESULTS.privacyShort, { name })}</p>
      {error && <p className="text-sm mt-3" role="alert" style={{ color: "hsl(var(--destructive))" }}>{error}</p>}
      <button type="button" className={`${btn} mt-6 ${step === "saving" ? "opacity-60 cursor-wait" : ""}`} style={forest}
        disabled={step === "saving"} onClick={submit}>{step === "saving" ? "Saving..." : RESULTS.emailButton}</button>
    </>);
  }

  return card(<p>Something went wrong. Please reload the page.</p>);
}
