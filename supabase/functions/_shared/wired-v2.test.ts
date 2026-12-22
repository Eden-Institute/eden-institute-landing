// Wired quiz v2 (2026-12-09): most / least scoring, the tie-breaker round, the portrait step and the home wiring.
// Spec: Wired_Quiz_v2_Redesign.md "Build spec for Lane 2".
import { assert, assertEquals, assertStringIncludes, assertThrows } from "jsr:@std/assert@1";
import {
  AnswerError, type Bank, blend, closeWirings, DOMAINS, type Domain, ENGINE_VERSION, ENGINE_VERSION_V2, homeWiring,
  isRenaissance, PORTRAIT_BLEND, PORTRAIT_NONE, portraitCode, portraitDomain, publicBank, rankDomains, rankWithTies,
  type RaterAnswers, type Scores, scoreRater, tieQuestions, validateBank,
} from "./wired-engine.ts";
import { cleanPortraitPick, homePair, type KidBank, kidTurnOpen, missingTieAnswers, nextStep, pairBlurb, portraitText, publicKidBank, resultsHome, scoreKidTurn } from "./wired-v2.ts";
import { headlineText, homeDots } from "./wired-v2-copy.ts";
import { cleanAnswers, cleanStartedAt } from "./wired-submit-core.ts";
import { v2Answers } from "./wired-submit-flow.ts";
import { WIRED_PDF_COPY } from "./wired-pdf-content.ts";

const dir = new URL("./wired-banks/", import.meta.url);
const load = (v: string): Bank => JSON.parse(Deno.readTextFileSync(new URL(`${v}.json`, dir)));
const SETS = ["k2", "g35", "g68", "g912", "teen", "adult"];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
/** Random complete v2 answers. */
function randomAnswers(bank: Bank, r: () => number): RaterAnswers {
  const scenarios: RaterAnswers["scenarios"] = {};
  for (const s of bank.scenarios) {
    const ids = s.options.map((o) => o.id);
    const m = Math.floor(r() * 3);
    let l = Math.floor(r() * 2);
    if (l >= m) l++;
    scenarios[s.id] = { most: ids[m], least: ids[l] };
  }
  const frequency: Record<string, number> = {};
  for (const f of bank.frequency) frequency[f.id] = 1 + Math.floor(r() * 5);
  return { scenarios, frequency };
}
/** Answers that put `order` on top: MOST for the earliest wiring in `order`, LEAST for the latest; how-often by `freq`. */
function answersFor(bank: Bank, order: Domain[], freq: Partial<Record<Domain, number>>): RaterAnswers {
  const rank = (d: Domain) => { const i = order.indexOf(d); return i < 0 ? 99 : i; };
  const scenarios: RaterAnswers["scenarios"] = {};
  for (const s of bank.scenarios) {
    const sorted = s.options.slice().sort((a, b) => rank(a.domain) - rank(b.domain));
    scenarios[s.id] = { most: sorted[0].id, least: sorted[2].id };
  }
  const frequency: Record<string, number> = {};
  for (const f of bank.frequency) frequency[f.id] = freq[f.domain] ?? 1;
  return { scenarios, frequency };
}

// Moment 12 option c (Ponderer) in every band: reading counts only for Storyteller (approved 12/9 6:55 PM + 19:12).
const PONDERER_S12: Record<string, string> = {
  k2: "daydream, or lie down and simply think",
  g35: "lie on the bed and think, or sit quietly and daydream",
  g68: "sit and think things over, or daydream",
  g912: "reflect, set goals for themselves, or just think things through",
  teen: "reflect, set goals for yourself, or just think things through",
  adult: "get time alone to think or reflect",
};

Deno.test("v2 banks: valid, most/least, same moments and how-often items as v1 (only the s12 Ponderer option reworded)", () => {
  for (const set of SETS) {
    const v1 = load(`${set}-v1`);
    const v2 = load(`${set}-v2`);
    assertEquals(validateBank(v2), [], v2.version);
    assertEquals(v2.answering, "most_least");
    assertEquals(v2.set_kind, v1.set_kind);
    assertEquals(v2.frequency, v1.frequency);
    assertEquals(v2.scale, v1.scale);
    assertEquals(v2.weights, v1.weights);
    assertEquals(v2.intro, v1.intro);
    assertEquals(v2.teaching_style, v1.teaching_style);
    for (const [i, s] of v1.scenarios.entries()) {
      const t = v2.scenarios[i];
      assertEquals(t.id, s.id);
      assertEquals(t.prompt, s.prompt);
      for (const [j, o] of s.options.entries()) {
        const p = t.options[j];
        assertEquals([p.id, p.domain], [o.id, o.domain]);
        if (o.id === `${set}-s12-c`) assertEquals([p.domain, p.text], ["ponderer", PONDERER_S12[set]]);
        else assertEquals(p.text, o.text, o.id);
      }
    }
    assertEquals(!!v2.tiebreak, set !== "adult" && set !== "teen", `${set}: tie-breaker for every child band; none for the teen form (12/9 tap) or adult`);
  }
});

Deno.test("v2 statement banks follow the question grid: 9 rounds, each wiring 3 times, no pair twice", () => {
  for (const set of ["k2", "g35", "g68", "g912"]) {
    const tb = load(`${set}-v2`).tiebreak!;
    assertEquals(tb.rounds.length, 9);
    assertEquals(tb.line, 10);
    assertEquals(tb.max_questions, 3);
    const per = new Map<string, number>();
    const pairs = new Set<string>();
    for (const r of tb.rounds) {
      assertEquals(r.options.length, 3);
      for (const o of r.options) per.set(o.domain, (per.get(o.domain) ?? 0) + 1);
      const ds = r.options.map((o) => o.domain).sort();
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
        const k = `${ds[i]}|${ds[j]}`;
        assert(!pairs.has(k), `${set}: ${k} twice`);
        pairs.add(k);
      }
    }
    for (const d of DOMAINS) assertEquals(per.get(d), 3, `${set} ${d}`);
  }
  assertEquals(load("g35-v2").tiebreak!.prompt, "Would {name} rather...?");
  // Grades 3-5 is the approved bank, word for word (spot checks across the grid).
  const g = load("g35-v2").tiebreak!.rounds;
  assertEquals(g[0].options.map((o) => [o.domain, o.text]), [
    ["storyteller", "hear one more chapter of a read-aloud"], ["organizer", "solve a tricky riddle or puzzle"], ["designer", "draw a map of a made-up land"],
  ]);
  assertEquals(g[8].options[2], { id: "g35w-r9c", domain: "cultivator", text: "take care of a pet or a farm animal" });
});

Deno.test("v2 score = round(100 x (0.5 x points/8 + 0.5 x (how-often - 1)/4)), most 2 / middle 1 / least 0", () => {
  for (const set of SETS) {
    const bank = load(`${set}-v2`);
    const r = rng(set.length * 977);
    for (let n = 0; n < 50; n++) {
      const a = randomAnswers(bank, r);
      const res = scoreRater(bank, a);
      for (const d of DOMAINS) {
        let pts = 0;
        for (const s of bank.scenarios) {
          const o = s.options.find((x) => x.domain === d);
          if (!o) continue;
          const ml = a.scenarios[s.id] as { most: string; least: string };
          pts += o.id === ml.most ? 2 : o.id === ml.least ? 0 : 1;
        }
        const f = a.frequency[bank.frequency.find((x) => x.domain === d)!.id];
        assertEquals(res.scores[d], Math.round(100 * (0.5 * pts / 8 + 0.5 * (f - 1) / 4)), `${set} ${d}`);
      }
      assertEquals(res.engine_version, ENGINE_VERSION_V2);
    }
  }
});

Deno.test("v1 banks still score one pick per moment, as before", () => {
  const bank = load("g35-v1");
  const scenarios: Record<string, string> = {};
  for (const s of bank.scenarios) scenarios[s.id] = s.options[0].id;
  const frequency = Object.fromEntries(bank.frequency.map((f) => [f.id, 3]));
  const r = scoreRater(bank, { scenarios, frequency });
  assertEquals(r.engine_version, ENGINE_VERSION);
  assertThrows(() => scoreRater(bank, { scenarios: { ...scenarios, [bank.scenarios[0].id]: { most: "a", least: "b" } }, frequency }), AnswerError);
});

Deno.test("v2 refuses a moment without two different taps", () => {
  const bank = load("g35-v2");
  const a = randomAnswers(bank, rng(1));
  const s0 = bank.scenarios[0];
  for (const bad of [{ most: s0.options[0].id, least: s0.options[0].id }, { most: s0.options[0].id, least: "x" }, s0.options[0].id]) {
    assertThrows(() => scoreRater(bank, { ...a, scenarios: { ...a.scenarios, [s0.id]: bad } }), AnswerError);
  }
});

Deno.test("publicBank tells the page to ask most / least (and still strips every scoring key)", () => {
  const p = publicBank(load("g35-v2"));
  assertEquals(p.answering, "most_least");
  assert(!JSON.stringify(p).includes("domain"));
  assert(!JSON.stringify(p).includes("tiebreak"));
  assertEquals(publicBank(load("g35-v1")).answering, undefined);
});

const S = (o: Partial<Scores>): Scores => Object.fromEntries(DOMAINS.map((d) => [d, o[d] ?? 0])) as Scores;

Deno.test("closeWirings: the 1st plus the 2nd/3rd within the line; nothing for a clear lead or a Renaissance profile", () => {
  const f = S({});
  assertEquals(closeWirings(S({ maker: 80, designer: 75, seeker: 60 }), f, 10), ["maker", "designer"]);
  assertEquals(closeWirings(S({ maker: 80, designer: 75, seeker: 71 }), f, 10), ["maker", "designer", "seeker"]);
  assertEquals(closeWirings(S({ maker: 80, designer: 70 }), f, 10), [], "10 points is a clear lead");
  const ren = S({ maker: 80, designer: 78, seeker: 76, psalmist: 74, ponderer: 72 });
  assert(isRenaissance(ren));
  assertEquals(closeWirings(ren, f, 10), []);
});

Deno.test("tie questions: A-B (2 close), A-B / A-C / B-C (3 close), each wiring's statements in bank order", () => {
  const bank = load("g35-v2");
  const f = S({});
  const two = tieQuestions(bank, S({ maker: 80, designer: 75, seeker: 50 }), f);
  assertEquals(two.map((q) => q.id), ["tb1"]);
  assertEquals(two[0].options.map((o) => o.domain), ["maker", "designer"]);
  const three = tieQuestions(bank, S({ maker: 80, designer: 75, seeker: 72 }), f);
  assertEquals(three.map((q) => q.options.map((o) => o.domain)), [["maker", "designer"], ["maker", "seeker"], ["designer", "seeker"]]);
  const ids = three.flatMap((q) => q.options.map((o) => o.id));
  assertEquals(new Set(ids).size, ids.length, "no statement asked twice");
  assertEquals(three[0].options[0].text, "build a fort out of boxes and blankets");
  assertEquals(three[1].options[0].text, "take apart an old gadget to see inside");
  assertEquals(tieQuestions(load("adult-v2"), S({ maker: 80, designer: 75 }), f), []);
});

Deno.test("tie-breaker answers reorder only the close wirings; the scores never change", () => {
  const bank = load("g35-v2");
  // Maker top (most in all its moments), Designer and Seeker close behind via how-often.
  const a = answersFor(bank, ["maker", "designer", "seeker"], { maker: 3, designer: 5, seeker: 5 });
  const base = scoreRater(bank, a);
  const qs = tieQuestions(bank, base.scores, base.frequency);
  assert(qs.length >= 1, JSON.stringify(base.scores));
  const close = closeWirings(base.scores, base.frequency, 10);
  const last = close[close.length - 1];
  // Pick the lowest close wiring every time it is offered, else the first offered.
  const tiebreak = Object.fromEntries(qs.map((q) => [q.id, (q.options.find((o) => o.domain === last) ?? q.options[0]).id]));
  const res = scoreRater(bank, { ...a, tiebreak });
  assertEquals(res.scores, base.scores);
  assertEquals(res.top3[0], last);
  assertEquals(new Set(res.top3.slice(0, close.length)), new Set(close));
  assertEquals(rankWithTies(base.scores, base.frequency, undefined), rankDomains(base.scores, base.frequency));
  // Partial or wrong tie answers are refused by the engine (wired-submit drops them first, see below).
  assertThrows(() => scoreRater(bank, { ...a, tiebreak: { tb9: "x" } }), AnswerError);
  assertThrows(() => scoreRater(bank, { ...a, tiebreak: { tb1: "g35w-r1a" } }), AnswerError);
});

Deno.test("blend: mom's tie-breaker carries into the blended order", () => {
  const scores = S({ maker: 80, designer: 76, seeker: 40 });
  const mom = { scores, frequency: S({}), tie: { points: { maker: 0, designer: 1 }, line: 10 } };
  const b = blend([{ role: "mom", session_id: "m", result: mom }]);
  assertEquals(b.top3.slice(0, 2), ["designer", "maker"]);
  assertEquals(b.blended_scores.maker, 80);
});

Deno.test("home wiring: her portrait pick in the top 3, else a 10-point lead, else a blend of the top 2", () => {
  const sc = S({ maker: 80, designer: 76, seeker: 70 });
  const top3: Domain[] = ["maker", "designer", "seeker"];
  assertEquals(homeWiring(top3, sc, false, portraitCode("seeker"), 10), { kind: "home", wiring: "seeker", side: "maker", by: "portrait" });
  assertEquals(homeWiring(top3, sc, false, portraitCode("maker"), 10), { kind: "home", wiring: "maker", side: "designer", by: "portrait" });
  assertEquals(homeWiring(top3, sc, false, PORTRAIT_BLEND, 10), { kind: "blend", wirings: ["maker", "designer"] });
  assertEquals(homeWiring(top3, sc, false, PORTRAIT_NONE, 10), { kind: "blend", wirings: ["maker", "designer"] });
  assertEquals(homeWiring(top3, sc, false, portraitCode("ponderer"), 10), { kind: "blend", wirings: ["maker", "designer"] });
  assertEquals(homeWiring(top3, S({ maker: 80, designer: 70 }), false, undefined, 10), { kind: "home", wiring: "maker", side: "designer", by: "lead" });
  assertEquals(homeWiring(top3, sc, true, portraitCode("maker"), 10), { kind: "renaissance" });
  for (const d of DOMAINS) assertEquals(portraitDomain(portraitCode(d)), d);
  assertEquals(new Set(DOMAINS.map(portraitCode)).size, 9);
});

Deno.test("portrait text = the approved short version without the wiring's name or its Bible line", () => {
  for (const d of DOMAINS) {
    const w = WIRED_PDF_COPY.writeups[d];
    const t = portraitText(d);
    assert(t.startsWith("Your child"), d);
    assert(!t.includes(w.name), `${d}: names the wiring: ${t}`);
    assert(!/\bLike\b/.test(t), `${d}: keeps the Bible line: ${t}`);
    // Every remaining sentence is the approved text (with "[Wiring]s" -> "They").
    const approved = w.short.join(" ").replace(new RegExp(`${w.name}s\\b`, "g"), "They");
    assert(approved.startsWith(t), `${d}: reworded: ${t}`);
  }
  assertEquals(portraitText("maker"), "Your child thinks with their hands and their whole body right now. They build, take apart, climb, cook, sew and fix. They want to do it, not just watch it.");
});

Deno.test("nextStep: tie-breaker questions one at a time, then the portrait step, then done", () => {
  const bank = load("g35-v2");
  const a = answersFor(bank, ["maker", "designer", "seeker"], { maker: 3, designer: 5, seeker: 5 });
  const base = scoreRater(bank, a);
  const qs = tieQuestions(bank, base.scores, base.frequency);
  const tiebreak: Record<string, string> = {};
  for (const [i, q] of qs.entries()) {
    const n = nextStep(bank, { ...a, tiebreak }, "{name}", { portrait: true, random: rng(i) });
    assertEquals(n.step, "tiebreak");
    if (n.step !== "tiebreak") return;
    assertEquals([n.n, n.of, n.question.id], [i + 1, qs.length, q.id]);
    assertEquals(n.question.prompt, "Would {name} rather...?");
    assert(!JSON.stringify(n).includes("domain"));
    tiebreak[q.id] = n.question.options[0].id;
  }
  const p = nextStep(bank, { ...a, tiebreak }, "Sam", { portrait: true, random: rng(9) });
  assertEquals(p.step, "portrait");
  if (p.step !== "portrait") return;
  assertEquals(p.prompt, "Which one sounds most like Sam?");
  assertEquals(p.options.length, 5);
  assertEquals(p.options.slice(3).map((o) => o.id), [PORTRAIT_BLEND, PORTRAIT_NONE]);
  const full = scoreRater(bank, { ...a, tiebreak });
  assertEquals(new Set(p.options.slice(0, 3).map((o) => portraitDomain(o.id))), new Set(full.top3));
  for (const o of p.options.slice(0, 3)) {
    assert(!DOMAINS.some((d) => o.text.includes(WIRED_PDF_COPY.writeups[d].name)));
    const d = portraitDomain(o.id)!;
    assertEquals(o.reveal?.name, WIRED_PDF_COPY.writeups[d].name);
    // The text plus the revealed line is the approved short version again (name swap aside).
    assert(o.reveal!.line.startsWith("Like "));
    assertEquals(`${o.text} ${o.reveal!.line}`, WIRED_PDF_COPY.writeups[d].short.join(" ").replace(new RegExp(`${WIRED_PDF_COPY.writeups[d].name}s\\b`, "g"), "They"));
  }
  assertEquals(nextStep(bank, { ...a, tiebreak }, "Sam", { portrait: false }).step, "done");
  assertEquals(nextStep(load("adult-v2"), randomAnswers(load("adult-v2"), rng(3)), "you", { portrait: true }).step, "done");
  assertEquals(nextStep(load("g35-v1"), { scenarios: {}, frequency: {} }, "Sam", { portrait: true }).step, "done");
});

Deno.test("submit: incomplete tie answers are dropped (never a lost quiz); a portrait pick outside the top 3 is dropped", () => {
  const bank = load("g35-v2");
  // The first random answer set with a 3-way tie (3 tie-breaker questions).
  let a = randomAnswers(bank, rng(1));
  for (let seed = 2; missingTieAnswers(bank, a).length < 3; seed++) a = randomAnswers(bank, rng(seed));
  const need = missingTieAnswers(bank, a);
  assertEquals(need, ["tb1", "tb2", "tb3"]);
  const partial = { ...a, tiebreak: { tb1: tieQuestions(bank, scoreRater(bank, a).scores, scoreRater(bank, a).frequency)[0].options[0].id } };
  const sub = { answers: structuredClone(partial) as RaterAnswers, bank_version: bank.version };
  v2Answers(bank, sub);
  assertEquals(sub.answers.tiebreak, undefined);
  const bad = { answers: { ...structuredClone(a), portrait_pick: portraitCode("cultivator") } as RaterAnswers, bank_version: bank.version };
  v2Answers(bank, bad);
  assertEquals(bad.answers.portrait_pick, undefined);
  const top = scoreRater(bank, a).top3[1];
  const good = { answers: { ...structuredClone(a), portrait_pick: portraitCode(top) } as RaterAnswers, bank_version: bank.version };
  v2Answers(bank, good);
  assertEquals(good.answers.portrait_pick, portraitCode(top));
  assertEquals(cleanPortraitPick(bank, { ...a, portrait_pick: PORTRAIT_NONE }), PORTRAIT_NONE);
});

Deno.test("cleanAnswers takes {most, least}, tie answers and a portrait pick, and nothing else", () => {
  const ok = cleanAnswers({ scenarios: { s1: { most: "a", least: "b" }, s2: "c" }, frequency: { f1: 3 }, tiebreak: { tb1: "x" }, portrait_pick: "p-k4" });
  assertEquals(ok, { scenarios: { s1: { most: "a", least: "b" }, s2: "c" }, frequency: { f1: 3 }, tiebreak: { tb1: "x" }, portrait_pick: "p-k4" });
  assertEquals(cleanAnswers({ scenarios: { s1: { most: "a", least: "b", extra: 1 } }, frequency: {} }), null);
  assertEquals(cleanAnswers({ scenarios: { s1: { most: "a" } }, frequency: {} }), null);
  assertEquals(cleanAnswers({ scenarios: {}, frequency: {}, tiebreak: { tb1: "a", tb2: "b", tb3: "c", tb4: "d" } }), null);
  assertEquals(cleanAnswers({ scenarios: {}, frequency: {}, portrait_pick: 5 }), null);
});

Deno.test("started_at: kept when plausible (up to 6 hours before), dropped otherwise, never refused", () => {
  const now = new Date("2026-12-10T02:00:00Z");
  assertEquals(cleanStartedAt("2026-12-10T01:52:30.000Z", now), "2026-12-10T01:52:30.000Z");
  assertEquals(cleanStartedAt("2026-12-09T19:00:00Z", now), null);
  assertEquals(cleanStartedAt("2026-12-10T02:05:00Z", now), null);
  assertEquals(cleanStartedAt("yesterday", now), null);
  assertEquals(cleanStartedAt(undefined, now), null);
});

Deno.test("results home: v2 follows her pick; a v1 quiz shows the top score as home (her 12/9 19:12 tap)", () => {
  const sc = S({ maker: 80, designer: 76, seeker: 70 });
  const top3: Domain[] = ["maker", "designer", "seeker"];
  assertEquals(resultsHome({ top3, scores: sc, renaissance: false, v2: false }), { kind: "home", wiring: "maker", side: "designer", by: "lead" });
  assertEquals(resultsHome({ top3, scores: sc, renaissance: false, v2: true, portraitPick: portraitCode("seeker") }), { kind: "home", wiring: "seeker", side: "maker", by: "portrait" });
  assertEquals(resultsHome({ top3, scores: sc, renaissance: false, v2: true, portraitPick: null }), { kind: "blend", wirings: ["maker", "designer"] });
  assertEquals(resultsHome({ top3, scores: sc, renaissance: true, v2: true }), { kind: "renaissance" });
  assertEquals(homePair({ kind: "home", wiring: "seeker", side: "maker", by: "portrait" }), ["seeker", "maker"]);
  assertEquals(homePair({ kind: "renaissance" }), null);
});

Deno.test("pair blurb: the approved blurb for any order of the two wirings", () => {
  assertEquals(pairBlurb("designer", "maker"), WIRED_PDF_COPY.pairs["designer+maker"]);
  assertEquals(pairBlurb("maker", "designer"), WIRED_PDF_COPY.pairs["designer+maker"]);
  let n = 0;
  for (const a of DOMAINS) for (const b of DOMAINS) if (a !== b) { assert(pairBlurb(a, b), `${a}+${b}`); n++; }
  assertEquals(n, 72);
});

// ── [Nickname]'s turn (grades 3-5, item 6) ──

const KID: KidBank = JSON.parse(Deno.readTextFileSync(new URL("./wired-banks/kid/g35-kid-v1.json", import.meta.url)));
const MIG = Deno.readTextFileSync(new URL("../../migrations/20261210020000_wired_v2_child_turn.sql", import.meta.url)).replace(/\r\n/g, "\n");
const W3 = Deno.readTextFileSync(new URL("../../migrations/20261119174139_wired_w3_submit_rpc.sql", import.meta.url)).replace(/\r\n/g, "\n");

Deno.test("kid bank = the approved grades 3-5 statement bank, read as 'Would you rather...?'", () => {
  assertEquals(KID.version, "g35-kid-v1");
  assertEquals(KID.prompt, "Would you rather...?");
  const g35 = load("g35-v2").tiebreak!.rounds;
  assertEquals(KID.rounds.map((r) => r.options.map((o) => [o.domain, o.text])), g35.map((r) => r.options.map((o) => [o.domain, o.text])));
  assert(!JSON.stringify(publicKidBank(KID)).includes("domain"));
});

Deno.test("kid turn: +1 per pick, each wiring offered 3 times (score = 100 x picks / 3); every round answered", () => {
  // Pick Maker whenever it is offered, else the first statement.
  const picks = Object.fromEntries(KID.rounds.map((r) => [r.id, (r.options.find((o) => o.domain === "maker") ?? r.options[0]).id]));
  const r = scoreKidTurn(KID, picks);
  assertEquals(r.scores.maker, 100);
  assertEquals(r.top3[0], "maker");
  assertEquals(DOMAINS.reduce((n, d) => n + Math.round((r.scores[d] * 3) / 100), 0), 9);
  const { [KID.rounds[0].id]: _drop, ...short } = picks;
  assertThrows(() => scoreKidTurn(KID, short), AnswerError);
  assertThrows(() => scoreKidTurn(KID, { ...picks, [KID.rounds[0].id]: KID.rounds[1].options[0].id }), AnswerError);
  assertThrows(() => scoreKidTurn(KID, { ...picks, "g35k-r99": "x" }), AnswerError);
});

Deno.test("child's-turn migration: role allowed, kid bank seeded inactive, and the RPC changes by exactly ONE line", () => {
  assertStringIncludes(MIG, "check (rater_role in ('mom', 'teen', 'observer', 'child_via_parent'))");
  const seed = /values \('g35-kid-v1', 'g3_5', \$bank\$([\s\S]*?)\$bank\$::jsonb, false, '2026-12-09'\)\non conflict \(version\) do nothing;/.exec(MIG);
  assert(seed, "kid bank insert");
  assertEquals(JSON.parse(seed![1]), KID);
  const fn = (s: string) => s.slice(s.indexOf("create or replace function public.wired_submit(p jsonb)"), s.indexOf("grant execute on function public.wired_submit(jsonb) to service_role;"));
  const before = fn(W3).split("\n"), after = fn(MIG).split("\n");
  assertEquals(after.length, before.length + 1);
  const added = after.filter((l, i) => l !== before[i - (i > after.findIndex((x, k) => x !== before[k]) ? 1 : 0)]);
  assertEquals(added.map((l) => l.trim()), ["and rater_role <> 'child_via_parent'"]);
  assertEquals(after.filter((l) => !l.includes("child_via_parent")), before);
});

Deno.test("headline words: one source for the page and the PDFs", () => {
  const n = (d: Domain) => WIRED_PDF_COPY.writeups[d].name;
  assertEquals(headlineText({ kind: "home", wiring: "maker", side: "designer", by: "portrait" }, "Lily", n), "Lily is a Maker, right now.");
  assertEquals(headlineText({ kind: "blend", wirings: ["maker", "designer"] }, "Lily", n), "Lily is a Maker-Designer blend, right now.");
  assertEquals(headlineText({ kind: "renaissance" }, "Lily", n), null);
  // 2026-12-12: "an Organizer" on the page, in the PDFs and in email 1 (one place); the nickname is never touched.
  assertEquals(headlineText({ kind: "home", wiring: "organizer", side: "maker", by: "portrait" }, "Lily", n), "Lily is an Organizer, right now.");
  assertEquals(headlineText({ kind: "blend", wirings: ["organizer", "maker"] }, "Lily", n), "Lily is an Organizer-Maker blend, right now.");
  assertEquals(headlineText({ kind: "blend", wirings: ["maker", "organizer"] }, "Is a Ollie $&", n), "Is a Ollie $& is a Maker-Organizer blend, right now.");
  assertEquals(homeDots({ kind: "blend", wirings: ["maker", "designer"] }, ["maker", "designer", "seeker"]), ["maker", "designer"]);
  assertEquals(homeDots({ kind: "renaissance" }, ["seeker", "maker", "designer"]), ["seeker"]);
});

Deno.test("the child's turn has its own switch, off unless WIRED_KID_TURN_OPEN is exactly 'true'", () => {
  const env = (v?: string) => ({ get: (k: string) => (k === "WIRED_KID_TURN_OPEN" ? v : undefined) });
  assertEquals(kidTurnOpen(env()), false);
  assertEquals(kidTurnOpen(env("1")), false);
  assertEquals(kidTurnOpen(env("true")), true);
});
