// The "Where do I start?" guide (/where-to-start, Camila 2026-12-29): four quick questions, one first step, one more in
// case it isn't right. No email, nothing stored, nothing sent. For the mom who isn't sure, so it never assumes she
// needs curriculum: the health and "all of it" answers go to health steps first, and with no school-age kids at home
// she sees a teaching step only if she asked for something to teach with.
//
// Band rule (Camila, 2026-09-24): grades 3-5 new to herbs start in Sprouts, so the $39 step is the Sprouts Starter,
// with the Seedlings Starter as the second link for grades 3-5.
import { BACK_TO_EDEN_CH1_ATTRS } from "./bookChapterOffer";
import { UBD_INTRO_ATTRS } from "./unschooledBook";
import type { WiredDoor } from "./wiredDoor";

export interface GuideOption { value: string; label: string }
export interface GuideQuestion { id: "need" | "home" | "ages" | "start"; q: string; options: GuideOption[] }

export const GUIDE_QUESTIONS: GuideQuestion[] = [
  { id: "need", q: "What's weighing on you most right now?", options: [
    { value: "health", label: "My family's health" },
    { value: "child", label: "School isn't fitting my child" },
    { value: "curriculum", label: "I need something to teach with" },
    { value: "all", label: "A little of everything" },
  ] },
  { id: "home", q: "Where do your kids learn right now?", options: [
    { value: "homeschool", label: "At home" },
    { value: "thinking", label: "In school, but I'm thinking about homeschooling" },
    { value: "school", label: "In school, and that's staying the same" },
    { value: "none", label: "I don't have school-age kids at home" },
  ] },
  { id: "ages", q: "What grades are they in?", options: [
    { value: "k2", label: "Kindergarten to 2nd" },
    { value: "g35", label: "3rd to 5th" },
    { value: "g6", label: "6th or older" },
    { value: "mix", label: "A mix of ages" },
  ] },
  { id: "start", q: "How would you like to begin?", options: [
    { value: "free", label: "With something free" },
    { value: "do", label: "With something we can do together" },
    { value: "read", label: "With something to read" },
  ] },
];

export type StepKey =
  | "book" | "chapter1" | "patternQuiz" | "herbActivity" | "wired" | "ubdIntro"
  | "starter" | "starterSeedlings" | "freeWeek" | "finder";

export interface Answers { need?: string; home?: string; ages?: string; start?: string }

/** The grades question is skipped when she has no school-age kids at home. */
export const questionsFor = (a: Answers): GuideQuestion[] =>
  GUIDE_QUESTIONS.filter((q) => q.id !== "ages" || a.home !== "none");

/** [first step, one more]. Never the same step twice. The Wired quiz asks about homeschooling (and until its launch is a
 *  homeschool tester sign-up), so a mom whose kids are staying in school is never sent to it. */
export function recommend(a: Answers): [StepKey, StepKey] {
  const kids = a.home !== "none";
  const homeschool = a.home === "homeschool" || a.home === "thinking";
  // Something to teach with, no school-age kids at home: a co-op teacher, a grandmother, a mom of little ones.
  if (!kids && a.need === "curriculum") return ["freeWeek", "finder"];
  if (!kids || a.need === "health" || a.need === "all") {
    if (a.start === "read") return ["book", "chapter1"];
    if (a.start === "do" && kids && a.ages !== "g6") return ["herbActivity", "chapter1"];
    if (a.start === "do") return ["patternQuiz", "chapter1"];
    return ["chapter1", a.need === "all" && homeschool ? "wired" : "patternQuiz"];
  }
  if (a.need === "child") {
    if (!homeschool) return ["ubdIntro", a.ages === "g6" ? "chapter1" : "herbActivity"];
    return a.start === "read" ? ["ubdIntro", "wired"] : ["wired", "ubdIntro"];
  }
  // Something to teach with. Eden's Table is K-5, so older kids go to the finder, which covers every grade.
  if (a.ages === "g6") return ["finder", homeschool ? "wired" : "ubdIntro"];
  if (a.start === "free") return ["freeWeek", "starter"];
  return ["starter", a.ages === "g35" ? "starterSeedlings" : "freeWeek"];
}

export interface Step {
  h: string; b: string; button: string; href: string; cta: string;
  /** Opens the shared sign-up pop-up instead of leaving the page (WaitlistController reads these). */
  attrs?: Record<string, string>;
}

export const guideSteps = (wired: WiredDoor): Record<StepKey, Step> => ({
  book: { h: "Read Back to Eden", b: "It teaches you how God designed the body and what symptoms are telling you, so you can stop guessing. From $14.99.", button: "See the book", href: "/back-to-eden", cta: "guide-book" },
  chapter1: { h: "Read Chapter 1 of Back to Eden, free", b: "One chapter on how God designed the body to live and heal. It comes to your inbox.", button: "Get Chapter 1 free", href: "/family-health", cta: "guide-chapter1", attrs: { ...BACK_TO_EDEN_CH1_ATTRS, "data-waitlist-form-name": "guide_bte_ch1" } },
  patternQuiz: { h: "Take the free Pattern Quiz", b: "Two minutes to find your body's pattern, and what it may be asking for.", button: "Take the Pattern Quiz", href: "/assessment", cta: "guide-pattern-quiz" },
  herbActivity: { h: "Do one herb activity together", b: "Every Monday, one plant from your kitchen cupboard: a Scripture to read, one simple activity and a notebook page. Free.", button: "Get the herb activity", href: "/herb-activity", cta: "guide-herb-activity" },
  wired: { h: "See how your child is wired", b: `Before you change anything, get to know how God made this child. ${wired.note}`, button: wired.button, href: wired.href, cta: wired.cta },
  ubdIntro: { h: "Read the Introduction to Unschooled by Design", b: "Camila's new book starts with the child God gave you, not with a scope and sequence. The Introduction is free.", button: "Read the Introduction free", href: "/unschooled-by-design", cta: "guide-ubd-intro", attrs: { ...UBD_INTRO_ATTRS, "data-waitlist-form-name": "guide_ubd_intro" } },
  starter: { h: "Start your first 9 weeks", b: "The Sprouts Starter (K-2) is Bible-based science with every lesson written out for you. If herbs are new to your family, start here, even with kids in grades 3 to 5. It's $39, and it downloads in about a minute.", button: "See the 9-week Starter, $39", href: "/starter", cta: "guide-starter" },
  starterSeedlings: { h: "Already know the basics? Look at grades 3 to 5", b: "The Seedlings Starter teaches a different set of plants, with more science and more writing. Also $39.", button: "See the Seedlings Starter", href: "/starter/seedlings", cta: "guide-starter-seedlings" },
  freeWeek: { h: "Teach one week free", b: "Five full Eden's Table lessons, ready to print. Try it with your kids before you spend anything.", button: "Get the free week", href: "/freebies", cta: "guide-free-week" },
  finder: { h: "Compare curriculum for their grades", b: "Our free finder lets you narrow homeschool programs to what fits your kids and your budget.", button: "Open the curriculum finder", href: "/curriculum-finder", cta: "guide-finder" },
});
