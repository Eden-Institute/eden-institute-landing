import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildEmailOne } from "./wired-email-one.ts";

Deno.test("email 1: approved subject, top 3 filled, private results link with its UTM, unsubscribe placeholder, readable footer", () => {
  const m = buildEmailOne({ firstName: "Sarah", nickname: "Lily", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en" });
  assertEquals(m.subject, "Lily's Wired results are here");
  assertStringIncludes(m.html, "Hi Sarah,");
  assertStringIncludes(m.html, "Their top 3 wirings right now: Maker, Designer and Cultivator.");
  assertStringIncludes(m.html, "Your free results PDF is attached");
  assertEquals(m.buttonUrl, "https://edeninstitute.health/wired/results?t=tok.en&utm_source=email&utm_medium=nurture&utm_campaign=learner_quiz&utm_content=email_1");
  assertStringIncludes(m.html, "See Lily&#39;s results".replace("&#39;", "'"));
  assertStringIncludes(m.html, "{{UNSUB_URL}}");
  assertStringIncludes(m.text, "{{UNSUB_URL}}");
  assertStringIncludes(m.html, "You're getting this because you took the Fearfully &amp; Wonderfully Wired quiz.");
  assertStringIncludes(m.html, "303 Holly Cir, Unit 3262, Clarksville, TN 37043");
  assertStringIncludes(m.html, "color:#E8E3DA");
  assertStringIncludes(m.html, "https://edeninstitute.health/wired/delete"); // W9: the approved Delete my quiz data link
  assert(!m.html.includes("[button]") && !m.text.includes("[") );
});

Deno.test("email 1 without a first name says a plain Hi,", () => {
  const m = buildEmailOne({ firstName: null, nickname: "Ben", top3: ["Seeker", "Ponderer", "Storyteller"], resultsToken: "x" });
  assertStringIncludes(m.html, "Hi,");
  assert(!m.html.includes("Hi ,"));
});

// 2026-11-30 (approved 18:48 CT, Wired_Quiz_Pilot_Pieces.md section 8): the tester version of em-1.
import { PILOT_NEXT_STEP } from "./wired-pilot-next-step.ts";

Deno.test("em-1 tester version: the approved Survey 1 line + plain link under the button, and the pilot footer", () => {
  const m = buildEmailOne({ firstName: "Miranda", nickname: "Lily", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en", surveyOneFor: "Lily" });
  const line = "Your next step as a tester is Survey 1, about 2 minutes. Finishing it unlocks Lily&#39;s Learner Blueprint:";
  const lineRaw = "Your next step as a tester is Survey 1, about 2 minutes. Finishing it unlocks Lily's Learner Blueprint:";
  assert(m.html.includes(lineRaw) || m.html.includes(line), "the approved line, with her child's nickname");
  assert(m.html.includes(">Answer Survey 1</a>"), "a plain link 'Answer Survey 1'");
  assert(m.html.includes("https://edeninstitute.health/wired/pilot?t=tok.en"), "the link goes to her tester page with her token");
  // Under the results button: the line comes after the button and before the next paragraph.
  const btn = m.html.indexOf("See Lily");
  const sv = m.html.indexOf("Your next step as a tester");
  const snap = m.html.indexOf("Remember, this is a snapshot");
  assert(btn > 0 && sv > btn && snap > sv, "order: button, Survey 1 line, then the rest");
  assert(m.html.includes(PILOT_NEXT_STEP.footerSentence.replace(/&/g, "&amp;")), "pilot footer sentence");
  assert(!m.html.includes("because you took the Fearfully"), "the paid footer sentence is gone");
  assert(m.html.includes("Unsubscribe from these emails") && m.html.includes("Delete my quiz data"), "rest of the footer unchanged");
  assert(m.text.includes(`${lineRaw}\nAnswer Survey 1: https://edeninstitute.health/wired/pilot?t=tok.en&utm_source=email&utm_medium=nurture`), "plain text carries the line and link");
  assert(m.text.includes(PILOT_NEXT_STEP.footerSentence));
  assertEquals(m.subject, "Lily's Wired results are here");
});

Deno.test("em-1 for everyone else is unchanged: no Survey 1 line, the paid footer", () => {
  const m = buildEmailOne({ firstName: "Sarah", nickname: "Lily", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en" });
  assert(!m.html.includes("Survey 1") && !m.text.includes("Survey 1"));
  assert(!m.html.includes("/wired/pilot"));
  assert(m.text.includes("You're getting this because you took the Fearfully & Wonderfully Wired quiz."));
});

// 2026-12-12 (Camila: "It's approved. Use your recommended pick on both cards"): the headline and the Renaissance line.
const BASE = { firstName: "Sarah", nickname: "Lily", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en" };

Deno.test("em-1 headline: one bold line between the greeting and the first paragraph, in both parts", () => {
  const m = buildEmailOne({ ...BASE, headline: "Lily is a Maker, right now.", renaissance: false });
  for (const body of [m.html, m.text]) {
    const at = body.indexOf("Lily is a Maker, right now.");
    assert(at > body.indexOf("Hi Sarah,") && at < body.indexOf("Here are Lily's results"), "greeting, headline, then the email");
    assertEquals(body.split("Lily is a Maker, right now.").length, 2, "said once");
  }
  assert(/font-weight:bold[^>]*>Lily is a Maker, right now\.<\/p>/.test(m.html));
  assertStringIncludes(m.html, "Their top 3 wirings right now: Maker, Designer and Cultivator.");
});

Deno.test("em-1 Renaissance child: the first approved sentence only, never a headline", () => {
  const line = "Lily has a Renaissance profile: five or more wirings sit close together right now.";
  const m = buildEmailOne({ ...BASE, headline: "Lily is a Maker, right now.", renaissance: true });
  assertStringIncludes(m.html, `>${line}</p>`);
  assertStringIncludes(m.text, `${line}\n\n`);
  assert(!m.html.includes("That's a gift") && !m.html.includes("is a Maker, right now"));
});

Deno.test("em-1 without a headline is the email as it was", () => {
  const old = buildEmailOne(BASE), none = buildEmailOne({ ...BASE, headline: null, renaissance: false });
  assertEquals(none.html, old.html);
  assertEquals(none.text, old.text);
});

Deno.test("em-1: every edeninstitute.health link carries all four UTMs, in the HTML and the plain text, tester version too", () => {
  const m = buildEmailOne({ ...BASE, headline: "Lily is a Maker, right now.", surveyOneFor: "Lily" });
  for (const [name, body] of [["html", m.html.replace(/&amp;/g, "&")], ["text", m.text]] as const) {
    const links = body.match(/https:\/\/(?:www\.)?edeninstitute\.health[^\s"'<>]*/g) ?? [];
    assert(links.some((l) => l.includes("/wired/results")) && links.some((l) => l.includes("/wired/pilot")) && links.some((l) => l.includes("/wired/delete")), name);
    for (const l of links) for (const k of ["utm_source=email", "utm_medium=nurture", "utm_campaign=learner_quiz", "utm_content=email_1"]) assertEquals(l.split(k).length, 2, `${name}: ${l} ${k}`);
  }
});

Deno.test("2026-12-12: 'See [Nickname]'s results' says which child, after the UTM tags; nothing else moves", () => {
  const id = "16fec4af-173d-4ddd-aadb-65d9add54a62";
  const o = { firstName: "Sarah", nickname: "Ben", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en" };
  const m = buildEmailOne({ ...o, childId: id });
  assertStringIncludes(m.html, `utm_content=email_1#child=${id}"`);
  assertEquals(m.html.replaceAll(`#child=${id}`, ""), buildEmailOne(o).html);
  assertEquals(m.text.replaceAll(`#child=${id}`, ""), buildEmailOne(o).text);
});

Deno.test("em-1 tester version for a SECOND child: the survey line names the child the survey unlocks, the rest names this child", () => {
  const m = buildEmailOne({ firstName: "Miranda", nickname: "Ben", top3: ["Maker", "Designer", "Cultivator"], resultsToken: "tok.en", surveyOneFor: "Lily" });
  assertEquals(m.subject, "Ben's Wired results are here");
  for (const s of [m.html, m.text]) {
    assert(s.includes("Finishing it unlocks Lily's Learner Blueprint:"), "Survey 1 unlocks Lily's");
    assert(!s.includes("unlocks Ben's Learner Blueprint"), "never promises Ben's");
  }
});
